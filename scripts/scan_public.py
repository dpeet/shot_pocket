#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Scan tracked files, full git history, or pushed commits against an out-of-repo denylist.

Usage:
    uv run scripts/scan_public.py tree
    uv run scripts/scan_public.py history
    uv run scripts/scan_public.py push <remote-name> [remote-url]
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from collections import Counter
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import IO

DEFAULT_DENYLIST = Path("~/.config/shotpocket/denylist.txt")
DEFAULT_ALLOWLIST = Path("~/.config/shotpocket/allowlist.txt")
BINARY_SNIFF_BYTES = 8192

Hit = tuple[str, str]


class ScanConfigError(ValueError):
    """Raised on malformed config files or fail-closed precondition failures (exit 2)."""


def _is_ascii_alnum(ch: str) -> bool:
    return ch.isascii() and ch.isalnum()


def _is_ascii_lower(ch: str) -> bool:
    return ch.isascii() and ch.islower()


def _is_ascii_upper(ch: str) -> bool:
    return ch.isascii() and ch.isupper()


def is_binary(data: bytes) -> bool:
    """Return True if data looks binary (NUL byte in the first 8 KB)."""
    return b"\x00" in data[:BINARY_SNIFF_BYTES]


def _split_lines(text: str) -> list[str]:
    """Split text on LF only (stripping trailing CR from CRLF) so control chars don't break lines."""
    if not text:
        return []
    lines = text.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    return [line.removesuffix("\r") for line in lines]


def _git_blob_sha(data: bytes) -> str:
    return hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()


def compile_entry(entry: str) -> re.Pattern[str]:
    """Compile a denylist entry for case-insensitive matching with flexible separators and plurals."""
    parts = entry.split()
    sep = r"(?:\s+|%20|[-_.+])?"
    body = sep.join(re.escape(part) for part in parts)
    # Match an optional single trailing 's, es, or s only when followed by a valid right boundary,
    # so camelCase words like AlphaSmith don't greedily consume the leading S.
    return re.compile(
        rf"{body}(?:(?:'s|es|s)(?=$|[^A-Za-z0-9]|(?-i:[A-Z])))?",
        re.IGNORECASE,
    )


def matches_entry(text: str, entry: str | re.Pattern[str]) -> bool:
    """Return True if entry matches text at identifier or camelCase boundaries.

    An entry matches case-insensitively where:
    - before the match: not an ASCII letter/digit, OR the first matched char is
      uppercase and the preceding char is a lowercase ASCII letter (camelCase);
    - after the match: not an ASCII letter/digit, OR the following char is an
      uppercase ASCII letter (camelCase).
    """
    pattern = compile_entry(entry) if isinstance(entry, str) else entry
    pos = 0
    text_len = len(text)
    while (match := pattern.search(text, pos)) is not None:
        start, end = match.span()
        if start == end:
            pos = start + 1
            if pos > text_len:
                break
            continue

        left_ok = (
            start == 0
            or not _is_ascii_alnum(text[start - 1])
            or (_is_ascii_lower(text[start - 1]) and _is_ascii_upper(text[start]))
        )
        right_ok = (
            end == text_len
            or not _is_ascii_alnum(text[end])
            or _is_ascii_upper(text[end])
        )
        if left_ok and right_ok:
            return True
        pos = start + 1
    return False


def matches_any(text: str, patterns: Sequence[re.Pattern[str]]) -> bool:
    """Return True if any compiled denylist pattern matches text."""
    return any(matches_entry(text, pattern) for pattern in patterns)


def load_denylist(path: Path) -> list[re.Pattern[str]]:
    """Load non-empty, non-comment entries from path and compile them."""
    entries: list[str] = []
    for lineno, raw in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), start=1):
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if "#" in stripped:
            raise ScanConfigError(
                f"{path}:{lineno}: invalid denylist entry (inline '#' is not allowed)"
            )
        if len(stripped) >= 2 and stripped[0] == stripped[-1] and stripped[0] in ('"', "'"):
            raise ScanConfigError(
                f"{path}:{lineno}: invalid denylist entry (must not be wrapped in quotes)"
            )
        entries.append(stripped)
    return [compile_entry(entry) for entry in entries]


def load_allowlist(path: Path | None) -> dict[str, list[str]]:
    """Load optional path:substring allowlist rules keyed by exact repo-relative path."""
    rules: dict[str, list[str]] = {}
    if path is None or not path.is_file():
        return rules
    for lineno, raw in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), start=1):
        line = raw.rstrip("\r\n")
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if ":" not in line:
            continue
        rel_path, substring = line.split(":", 1)
        if not substring.strip():
            raise ScanConfigError(
                f"{path}:{lineno}: invalid allowlist entry (empty substring)"
            )
        rules.setdefault(rel_path, []).append(substring)
    return rules


def is_allowlisted(path: str, line: str, allowlist: dict[str, list[str]]) -> bool:
    """Return True if an exact-path allowlist rule's substring appears in line."""
    return any(substring in line for substring in allowlist.get(path, ()))


def load_approved_images(repo_root: Path) -> set[str]:
    """Load approved git blob SHA-1s from scripts/approved-images.txt in the repo."""
    approved_path = repo_root / "scripts" / "approved-images.txt"
    if not approved_path.is_file():
        return set()
    approved: set[str] = set()
    for raw in approved_path.read_text(encoding="utf-8-sig").splitlines():
        body = raw.split("#", 1)[0].strip().lower()
        if body:
            approved.add(body)
    return approved


def _git_text(args: Sequence[str], cwd: Path) -> str:
    res = subprocess.run(
        ["git", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )
    return res.stdout


def _git_bytes(args: Sequence[str], cwd: Path) -> bytes:
    res = subprocess.run(
        ["git", *args],
        cwd=cwd,
        capture_output=True,
        check=True,
    )
    return res.stdout


def _find_repo_root(start: Path) -> Path:
    res = subprocess.run(
        ["git", "rev-parse", "--show-toplevel"],
        cwd=start,
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode == 0 and res.stdout.strip():
        return Path(res.stdout.strip())
    return start


def _is_zero_sha(sha: str) -> bool:
    return bool(sha) and all(ch == "0" for ch in sha)


def _read_exact(stream: IO[bytes], size: int) -> bytes:
    chunks: list[bytes] = []
    remaining = size
    while remaining > 0:
        chunk = stream.read(remaining)
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def _iter_cat_file_batch(
    repo_root: Path,
    shas: Sequence[str],
) -> Iterator[tuple[str, bytes, bytes]]:
    """Yield (sha, obj_type, data) for each existing git object in shas."""
    unique = list(dict.fromkeys(shas))
    if not unique:
        return
    with tempfile.TemporaryFile() as sha_input:
        for sha in unique:
            sha_input.write(f"{sha}\n".encode("ascii"))
        sha_input.seek(0)
        proc = subprocess.Popen(
            ["git", "cat-file", "--batch"],
            cwd=repo_root,
            stdin=sha_input,
            stdout=subprocess.PIPE,
        )
        assert proc.stdout is not None
        try:
            while True:
                header = proc.stdout.readline()
                if not header:
                    break
                parts = header.rstrip(b"\n").split(b" ")
                if len(parts) < 3 or parts[1] == b"missing":
                    continue
                obj_sha = parts[0].decode("ascii")
                obj_type = parts[1]
                size = int(parts[2])
                data = _read_exact(proc.stdout, size)
                _read_exact(proc.stdout, 1)  # trailing newline
                yield obj_sha, obj_type, data
        finally:
            proc.stdout.close()
            proc.wait()
        if proc.returncode != 0:
            raise subprocess.CalledProcessError(proc.returncode, proc.args)


def _run_gitleaks(args: Sequence[str], cwd: Path) -> list[str]:
    if shutil.which("gitleaks") is None:
        print(
            "scan-public: warning: gitleaks not installed, skipping secret scan",
            file=sys.stderr,
        )
        return []
    res = subprocess.run(
        ["gitleaks", *args, "--no-banner", "--no-color", "--redact", "-f", "json", "-r", "-"],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if res.returncode == 0:
        return []
    count = 1
    try:
        parsed = json.loads(res.stdout)
        if isinstance(parsed, list) and len(parsed) > 0:
            count = len(parsed)
    except json.JSONDecodeError:
        pass
    return [f"gitleaks:{count} finding(s)"]


def _scan_tag_object(
    tag_sha: str,
    data: bytes,
    patterns: Sequence[re.Pattern[str]],
) -> list[Hit]:
    """Scan an annotated tag object's headers (tagger/tag name) and message body."""
    hits: list[Hit] = []
    text = data.decode("utf-8", errors="replace")
    header_part, sep, body_part = text.partition("\n\n")
    for header_line in _split_lines(header_part):
        if header_line.startswith("tagger ") and matches_any(header_line[7:], patterns):
            hits.append(("identity", f"identity:{tag_sha}"))
        elif header_line.startswith("tag ") and matches_any(header_line[4:], patterns):
            hits.append(("tag", f"tag:{tag_sha}:header"))
    if sep:
        for lineno, line in enumerate(_split_lines(body_part), start=1):
            if matches_any(line, patterns):
                hits.append(("tag", f"tag:{tag_sha}:{lineno}"))
    return hits


def _tag_target_sha(data: bytes) -> str | None:
    """Return the target object SHA from an annotated tag payload."""
    header_bytes = data.split(b"\n\n", 1)[0]
    for line in header_bytes.decode("utf-8", errors="replace").splitlines():
        if line.startswith("object "):
            target = line[7:].strip()
            if target:
                return target
    return None


def _parse_diff_tree_raw(
    raw: bytes,
) -> list[tuple[str, str, str, str, str, str, str]]:
    """Parse NUL-delimited `--raw --no-abbrev --no-commit-id -z` git diff output.

    Returns list of (status, old_mode, new_mode, old_sha, new_sha, src_path, dst_path).
    """
    tokens = raw.split(b"\x00")
    entries: list[tuple[str, str, str, str, str, str, str]] = []
    idx = 0
    total = len(tokens)
    while idx < total:
        token = tokens[idx]
        idx += 1
        if not token:
            continue
        header = token.decode("utf-8", errors="replace").lstrip("\n")
        if not header.startswith(":"):
            continue
        fields = header[1:].split()
        if len(fields) < 5:
            continue
        old_mode, new_mode, old_sha, new_sha, status = fields[:5]
        if status.startswith(("R", "C")):
            if idx + 1 >= total:
                break
            src_path = tokens[idx].decode("utf-8", errors="replace")
            dst_path = tokens[idx + 1].decode("utf-8", errors="replace")
            idx += 2
        else:
            if idx >= total:
                break
            dst_path = tokens[idx].decode("utf-8", errors="replace")
            src_path = dst_path
            idx += 1
        entries.append((status, old_mode, new_mode, old_sha, new_sha, src_path, dst_path))
    return entries


def _scan_tree_hits(
    repo_root: Path,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[Hit]:
    hits: list[Hit] = []
    raw_paths = _git_bytes(["ls-files", "-z"], repo_root)
    tracked = [p.decode("utf-8", errors="replace") for p in raw_paths.split(b"\x00") if p]

    for rel_path in tracked:
        if matches_any(rel_path, patterns):
            hits.append(("path", f"path:{rel_path}"))
        full_path = repo_root / rel_path
        if full_path.is_symlink() or not full_path.is_file():
            continue
        data = full_path.read_bytes()
        if is_binary(data):
            if _git_blob_sha(data) not in approved_images:
                hits.append(("binary", f"binary:{rel_path}"))
            continue
        text = data.decode("utf-8", errors="replace")
        for lineno, line in enumerate(_split_lines(text), start=1):
            if matches_any(line, patterns) and not is_allowlisted(rel_path, line, allowlist):
                hits.append(("blob", f"{rel_path}:{lineno}"))

    head_check = subprocess.run(
        ["git", "rev-parse", "--verify", "HEAD"],
        cwd=repo_root,
        capture_output=True,
        check=False,
    )
    if head_check.returncode == 0:
        with tempfile.TemporaryDirectory(prefix="scan-public-tree-") as tmp:
            tmp_path = Path(tmp)
            tar_path = tmp_path / "head.tar"
            extract_dir = tmp_path / "tree"
            extract_dir.mkdir()
            subprocess.run(
                ["git", "archive", "--format=tar", f"--output={tar_path}", "HEAD"],
                cwd=repo_root,
                check=True,
            )
            with tarfile.open(tar_path, "r:") as archive:
                archive.extractall(extract_dir, filter="data")
            for finding in _run_gitleaks(["dir", str(extract_dir)], cwd=repo_root):
                hits.append(("gitleaks", finding))
    else:
        print(
            "scan-public: warning: HEAD not found, skipping gitleaks dir scan",
            file=sys.stderr,
        )

    return hits


def scan_tree(
    repo_root: Path,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str] | None = None,
) -> list[str]:
    """Scan all tracked files, paths, and unapproved binaries, then run gitleaks dir on HEAD."""
    approved = approved_images if approved_images is not None else set()
    return [msg for _, msg in _scan_tree_hits(repo_root, patterns, allowlist, approved)]


def _scan_history_hits(
    repo_root: Path,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[Hit]:
    hits: list[Hit] = []

    # 1. Ref names
    refs_out = _git_text(["for-each-ref", "--format=%(refname)"], repo_root)
    for refname in _split_lines(refs_out):
        if refname and matches_any(refname, patterns):
            hits.append(("ref", f"ref:{refname}"))

    # 2. Commit identities and messages
    log_out = _git_text(
        ["log", "--all", "--format=%x1e%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B"],
        repo_root,
    )
    for record in log_out.split("\x1e"):
        if not record:
            continue
        parts = record.split("\x00", 5)
        if len(parts) < 6:
            continue
        commit_sha, author_name, author_email, committer_name, committer_email, body = parts
        if any(
            matches_any(field, patterns)
            for field in (author_name, author_email, committer_name, committer_email)
        ):
            hits.append(("identity", f"identity:{commit_sha}"))
        for lineno, line in enumerate(_split_lines(body), start=1):
            if matches_any(line, patterns):
                hits.append(("message", f"message:{commit_sha}:{lineno}"))

    # 3. Every tree path and blob->tree-paths mapping across all commits
    sha_to_paths: dict[str, list[str]] = {}
    seen_paths: set[str] = set()
    ordered_paths: list[str] = []

    def _add_path(path: str) -> None:
        if path and path not in seen_paths:
            seen_paths.add(path)
            ordered_paths.append(path)

    def _add_sha_path(sha: str, path: str) -> None:
        if not path or _is_zero_sha(sha):
            return
        paths = sha_to_paths.setdefault(sha.lower(), [])
        if path not in paths:
            paths.append(path)

    raw_log = _git_bytes(
        [
            "log",
            "--all",
            "-m",
            "--no-renames",
            "--raw",
            "--no-abbrev",
            "--no-commit-id",
            "--format=",
            "-z",
        ],
        repo_root,
    )
    for _status, old_mode, new_mode, old_sha, new_sha, src_path, dst_path in _parse_diff_tree_raw(
        raw_log
    ):
        _add_path(dst_path)
        if src_path != dst_path:
            _add_path(src_path)
        if new_mode != "160000":
            _add_sha_path(new_sha, dst_path)
        if old_mode != "160000":
            _add_sha_path(old_sha, src_path)

    # 4. All reachable objects (including tag objects and blobs listed with empty paths)
    rev_out = _git_text(["rev-list", "--all", "--objects"], repo_root)
    ordered_shas: list[str] = []
    seen_shas: set[str] = set()
    rev_list_path: dict[str, str] = {}

    for entry in _split_lines(rev_out):
        if not entry:
            continue
        sha, sep, path = entry.partition(" ")
        sha_lower = sha.lower()
        if sha_lower not in seen_shas:
            seen_shas.add(sha_lower)
            ordered_shas.append(sha_lower)
        if sep and path:
            rev_list_path.setdefault(sha_lower, path)

    blob_hits: list[Hit] = []
    for obj_sha, obj_type, data in _iter_cat_file_batch(repo_root, ordered_shas):
        obj_sha_lower = obj_sha.lower()
        if obj_type == b"tag":
            blob_hits.extend(_scan_tag_object(obj_sha, data, patterns))
            continue
        if obj_type == b"tree":
            tree_path = rev_list_path.get(obj_sha_lower, "")
            if tree_path:
                _add_path(tree_path)
            continue
        if obj_type != b"blob":
            continue

        paths = list(sha_to_paths.get(obj_sha_lower, ()))
        rl_path = rev_list_path.get(obj_sha_lower, "")
        if rl_path:
            _add_path(rl_path)
            if rl_path not in paths:
                paths.append(rl_path)
        if not paths:
            paths = [""]

        if is_binary(data):
            if obj_sha_lower not in approved_images:
                for path in paths:
                    blob_hits.append(("binary", f"binary:{obj_sha}({path})"))
            continue

        text = data.decode("utf-8", errors="replace")
        for lineno, line in enumerate(_split_lines(text), start=1):
            if matches_any(line, patterns):
                for path in paths:
                    if not is_allowlisted(path, line, allowlist):
                        blob_hits.append(("blob", f"{obj_sha}({path}):{lineno}"))

    for path in ordered_paths:
        if matches_any(path, patterns):
            hits.append(("path", f"path:{path}"))

    hits.extend(blob_hits)

    # 5. gitleaks over full history
    for finding in _run_gitleaks(["git", "."], cwd=repo_root):
        hits.append(("gitleaks", finding))

    return hits


def scan_history(
    repo_root: Path,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[str]:
    """Scan all reachable blobs, paths, commits, tags, identities, refs, binaries, and gitleaks."""
    return [msg for _, msg in _scan_history_hits(repo_root, patterns, allowlist, approved_images)]


def _filter_local_commits(repo_root: Path, shas: Sequence[str]) -> list[str]:
    """Return deduplicated local commit SHAs for any sha in shas that peels to a local commit."""
    unique = list(dict.fromkeys(shas))
    if not unique:
        return []
    inp = "".join(f"{sha}^{{commit}}\n" for sha in unique)
    res = subprocess.run(
        ["git", "cat-file", "--batch-check=%(objectname) %(objecttype)"],
        cwd=repo_root,
        input=inp,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )
    commits: list[str] = []
    seen: set[str] = set()
    for line in res.stdout.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1] == "commit":
            commit_sha = parts[0]
            if commit_sha not in seen:
                seen.add(commit_sha)
                commits.append(commit_sha)
    return commits


def _fetch_remote_commit_tips(repo_root: Path, remote_name: str) -> list[str]:
    """Query `git ls-remote <remote_name>` and return tips that exist locally as commits."""
    res = subprocess.run(
        ["git", "ls-remote", remote_name],
        cwd=repo_root,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if res.returncode != 0:
        detail = res.stderr.strip() or f"exit status {res.returncode}"
        raise ScanConfigError(f"git ls-remote {remote_name} failed: {detail}")

    candidate_shas: list[str] = []
    for line in res.stdout.splitlines():
        parts = line.split()
        if parts:
            candidate_shas.append(parts[0])
    return _filter_local_commits(repo_root, candidate_shas)


def _peel_pushed_object(
    repo_root: Path,
    sha: str,
    patterns: Sequence[re.Pattern[str]],
    seen_tags: set[str],
) -> tuple[str | None, list[Hit]]:
    """Peel tag objects starting at sha, scanning each annotated tag object.

    Returns (peeled_commit_sha_or_None, hits).
    """
    hits: list[Hit] = []
    current = sha
    visited: set[str] = set()
    while True:
        obj_type = _git_text(["cat-file", "-t", current], repo_root).strip()
        if obj_type != "tag":
            return (current if obj_type == "commit" else None, hits)
        if current in visited:
            return (None, hits)
        visited.add(current)
        tag_data = _git_bytes(["cat-file", "tag", current], repo_root)
        if current not in seen_tags:
            seen_tags.add(current)
            hits.extend(_scan_tag_object(current, tag_data, patterns))
        next_sha = _tag_target_sha(tag_data)
        if not next_sha:
            return (None, hits)
        current = next_sha


def _scan_pushed_commit(
    repo_root: Path,
    commit: str,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[Hit]:
    hits: list[Hit] = []

    # 1. Commit identity and message
    meta = _git_text(
        ["log", "-1", "--format=%an%x00%ae%x00%cn%x00%ce%x00%B", commit],
        repo_root,
    )
    parts = meta.split("\x00", 4)
    if len(parts) == 5:
        author_name, author_email, committer_name, committer_email, body = parts
        if any(
            matches_any(field, patterns)
            for field in (author_name, author_email, committer_name, committer_email)
        ):
            hits.append(("identity", f"identity:{commit}"))
        for lineno, line in enumerate(_split_lines(body), start=1):
            if matches_any(line, patterns):
                hits.append(("message", f"message:{commit}:{lineno}"))

    # 2. Added/modified/renamed/copied/type-changed entries via NUL-delimited raw diff-tree
    raw_tree = _git_bytes(
        [
            "-c",
            "core.quotepath=false",
            "diff-tree",
            "-r",
            "--root",
            "-m",
            "--raw",
            "--no-abbrev",
            "--no-commit-id",
            "-z",
            commit,
        ],
        repo_root,
    )
    entries = _parse_diff_tree_raw(raw_tree)

    checked_paths: set[str] = set()
    sha_to_paths: dict[str, list[str]] = {}
    ordered_shas: list[str] = []
    for status, _old_mode, new_mode, _old_sha, new_sha, _src_path, dst_path in entries:
        if not status or status.startswith("D") or _is_zero_sha(new_sha):
            continue
        if status[0] not in ("A", "M", "R", "C", "T"):
            continue
        if status[0] in ("A", "R", "C") and dst_path not in checked_paths:
            checked_paths.add(dst_path)
            if matches_any(dst_path, patterns):
                hits.append(("path", f"path:{commit}:{dst_path}"))
        if new_mode != "160000":
            blob_sha = new_sha.lower()
            if blob_sha not in sha_to_paths:
                sha_to_paths[blob_sha] = []
                ordered_shas.append(blob_sha)
            if dst_path not in sha_to_paths[blob_sha]:
                sha_to_paths[blob_sha].append(dst_path)

    # 3. Full new blobs via git cat-file --batch (both unapproved binaries and text lines)
    for obj_sha, obj_type, data in _iter_cat_file_batch(repo_root, ordered_shas):
        if obj_type != b"blob":
            continue
        blob_sha = obj_sha.lower()
        paths = sha_to_paths.get(blob_sha, ())
        if is_binary(data):
            if blob_sha not in approved_images:
                for dst_path in paths:
                    hits.append(("binary", f"binary:{commit}:{dst_path}"))
            continue
        text = data.decode("utf-8", errors="replace")
        for lineno, line in enumerate(_split_lines(text), start=1):
            if matches_any(line, patterns):
                for dst_path in paths:
                    if not is_allowlisted(dst_path, line, allowlist):
                        hits.append(("blob", f"{commit}:{dst_path}:{lineno}"))

    return hits


def _scan_push_hits(
    repo_root: Path,
    remote_name: str,
    stdin_lines: Sequence[str],
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[Hit]:
    hits: list[Hit] = []
    commits: list[str] = []
    seen_commits: set[str] = set()
    seen_tags: set[str] = set()

    remote_tips = _fetch_remote_commit_tips(repo_root, remote_name)

    for raw in stdin_lines:
        parts = raw.strip().split()
        if len(parts) < 4:
            continue
        _local_ref, local_sha, remote_ref, remote_sha = parts[:4]
        if _is_zero_sha(local_sha):
            continue
        if matches_any(remote_ref, patterns):
            hits.append(("ref", f"ref:{remote_ref}"))

        peeled_commit, tag_hits = _peel_pushed_object(
            repo_root, local_sha, patterns, seen_tags
        )
        hits.extend(tag_hits)
        if peeled_commit is None:
            hits.append(("tag-target", f"tag-target:{remote_ref}"))
            continue

        excludes = list(remote_tips)
        if not _is_zero_sha(remote_sha):
            for tip in _filter_local_commits(repo_root, [remote_sha]):
                if tip not in excludes:
                    excludes.append(tip)

        rev_input = "\n".join([peeled_commit, *(f"^{tip}" for tip in excludes)]) + "\n"
        rev_res = subprocess.run(
            ["git", "rev-list", "--stdin"],
            cwd=repo_root,
            input=rev_input,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=True,
        )
        for sha in rev_res.stdout.splitlines():
            if sha and sha not in seen_commits:
                seen_commits.add(sha)
                commits.append(sha)

    for commit in commits:
        hits.extend(_scan_pushed_commit(repo_root, commit, patterns, allowlist, approved_images))

    return hits


def scan_push(
    repo_root: Path,
    remote_name: str,
    stdin_lines: Sequence[str],
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[str]:
    """Scan all commits and tag objects made newly reachable by a git push."""
    return [
        msg
        for _, msg in _scan_push_hits(
            repo_root, remote_name, stdin_lines, patterns, allowlist, approved_images
        )
    ]


def _resolve_denylist_path() -> Path:
    env_val = os.environ.get("SHOTPOCKET_DENYLIST")
    return Path(env_val if env_val else DEFAULT_DENYLIST).expanduser()


def _resolve_allowlist_path() -> Path | None:
    env_val = os.environ.get("SHOTPOCKET_ALLOWLIST")
    if env_val is not None:
        return Path(env_val).expanduser() if env_val else None
    return DEFAULT_ALLOWLIST.expanduser()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="scan_public.py",
        description="Scan tracked tree, git history, or pushed commits against a denylist.",
    )
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("tree", help="Scan tracked files, paths, and gitleaks dir on HEAD.")
    sub.add_parser("history", help="Scan full reachable git history and gitleaks git.")
    push_parser = sub.add_parser("push", help="Pre-push hook mode reading ref updates on stdin.")
    push_parser.add_argument("remote_name")
    push_parser.add_argument("remote_url", nargs="?", default="")

    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:
        return exc.code if isinstance(exc.code, int) else 2

    denylist_path = _resolve_denylist_path()
    if not denylist_path.is_file():
        print(f"denylist not found: {denylist_path}", file=sys.stderr)
        return 2
    try:
        patterns = load_denylist(denylist_path)
    except ScanConfigError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if not patterns:
        print(f"denylist not found: {denylist_path}", file=sys.stderr)
        return 2

    try:
        allowlist = load_allowlist(_resolve_allowlist_path())
    except ScanConfigError as exc:
        print(str(exc), file=sys.stderr)
        return 2

    repo_root = _find_repo_root(Path.cwd())
    approved_images = load_approved_images(repo_root)

    mode: str = args.mode
    try:
        if mode == "tree":
            hits = _scan_tree_hits(repo_root, patterns, allowlist, approved_images)
        elif mode == "history":
            hits = _scan_history_hits(repo_root, patterns, allowlist, approved_images)
        elif mode == "push":
            stdin_lines = sys.stdin.read().splitlines()
            hits = _scan_push_hits(
                repo_root,
                args.remote_name,
                stdin_lines,
                patterns,
                allowlist,
                approved_images,
            )
        else:
            print(f"unknown mode: {mode}", file=sys.stderr)
            return 2
    except ScanConfigError as exc:
        print(str(exc), file=sys.stderr)
        return 2

    if os.environ.get("SCAN_PUBLIC_REDACT") == "1":
        counts: Counter[str] = Counter(kind for kind, _ in hits)
        for kind in sorted(counts):
            print(f"{kind}: {counts[kind]}")
    else:
        for _, msg in hits:
            print(msg)
    print(f"scan-public: {mode}: {len(hits)} hit(s)", file=sys.stderr)
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
