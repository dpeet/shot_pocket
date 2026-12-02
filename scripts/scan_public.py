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
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from collections.abc import Sequence
from pathlib import Path
from typing import IO

DEFAULT_DENYLIST = Path("~/.config/shotpocket/denylist.txt")
DEFAULT_ALLOWLIST = Path("~/.config/shotpocket/allowlist.txt")
BINARY_SNIFF_BYTES = 8192
HUNK_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")


def _is_ascii_alnum(ch: str) -> bool:
    return ch.isascii() and ch.isalnum()


def _is_ascii_lower(ch: str) -> bool:
    return ch.isascii() and ch.islower()


def _is_ascii_upper(ch: str) -> bool:
    return ch.isascii() and ch.isupper()


def is_binary(data: bytes) -> bool:
    """Return True if data looks binary (NUL byte in the first 8 KB)."""
    return b"\x00" in data[:BINARY_SNIFF_BYTES]


def compile_entry(entry: str) -> re.Pattern[str]:
    """Compile a denylist entry for case-insensitive matching with flexible inner whitespace."""
    parts = entry.split()
    body = r"\s+".join(re.escape(part) for part in parts)
    return re.compile(body, re.IGNORECASE)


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
    for raw in path.read_text(encoding="utf-8").splitlines():
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        entries.append(stripped)
    return [compile_entry(entry) for entry in entries]


def load_allowlist(path: Path | None) -> dict[str, list[str]]:
    """Load optional path:substring allowlist rules keyed by exact repo-relative path."""
    rules: dict[str, list[str]] = {}
    if path is None or not path.is_file():
        return rules
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.rstrip("\r\n")
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if ":" not in line:
            continue
        rel_path, substring = line.split(":", 1)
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
    for raw in approved_path.read_text(encoding="utf-8").splitlines():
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


def scan_tree(
    repo_root: Path,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
) -> list[str]:
    """Scan all tracked files and paths, then run gitleaks dir on git archive HEAD."""
    hits: list[str] = []
    raw_paths = _git_bytes(["ls-files", "-z"], repo_root)
    tracked = [p.decode("utf-8", errors="replace") for p in raw_paths.split(b"\x00") if p]

    for rel_path in tracked:
        if matches_any(rel_path, patterns):
            hits.append(f"path:{rel_path}")
        full_path = repo_root / rel_path
        if full_path.is_symlink() or not full_path.is_file():
            continue
        data = full_path.read_bytes()
        if is_binary(data):
            continue
        text = data.decode("utf-8", errors="replace")
        for lineno, line in enumerate(text.splitlines(), start=1):
            if matches_any(line, patterns) and not is_allowlisted(rel_path, line, allowlist):
                hits.append(f"{rel_path}:{lineno}")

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
            hits.extend(_run_gitleaks(["dir", str(extract_dir)], cwd=repo_root))
    else:
        print(
            "scan-public: warning: HEAD not found, skipping gitleaks dir scan",
            file=sys.stderr,
        )

    return hits


def scan_history(
    repo_root: Path,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[str]:
    """Scan all reachable blobs, paths, commit messages, ref names, binaries, and gitleaks git."""
    hits: list[str] = []

    # 1. Ref names
    refs_out = _git_text(["for-each-ref", "--format=%(refname)"], repo_root)
    for refname in refs_out.splitlines():
        if refname and matches_any(refname, patterns):
            hits.append(f"ref:{refname}")

    # 2. Commit messages
    log_out = _git_text(["log", "--all", "--format=%x1e%H%x00%B"], repo_root)
    for record in log_out.split("\x1e"):
        if not record:
            continue
        commit_sha, sep, body = record.partition("\x00")
        if not sep:
            continue
        for lineno, line in enumerate(body.splitlines(), start=1):
            if matches_any(line, patterns):
                hits.append(f"message:{commit_sha}:{lineno}")

    # 3. Objects (blobs + tree-entry paths)
    rev_out = _git_text(["rev-list", "--all", "--objects"], repo_root)
    sha_to_path: dict[str, str] = {}
    ordered_shas: list[str] = []
    seen_paths: set[str] = set()
    ordered_paths: list[str] = []

    for entry in rev_out.splitlines():
        if not entry:
            continue
        sha, sep, path = entry.partition(" ")
        if sep and path:
            if sha not in sha_to_path:
                sha_to_path[sha] = path
                ordered_shas.append(sha)
            if path not in seen_paths:
                seen_paths.add(path)
                ordered_paths.append(path)

    # Also gather every path ever touched in commits so duplicate/empty blobs cannot hide a path.
    name_only_raw = _git_bytes(
        ["log", "--all", "-m", "--format=", "--name-only", "-z"],
        repo_root,
    )
    for raw_path in name_only_raw.split(b"\x00"):
        if not raw_path:
            continue
        path = raw_path.decode("utf-8", errors="replace")
        if path not in seen_paths:
            seen_paths.add(path)
            ordered_paths.append(path)

    for path in ordered_paths:
        if matches_any(path, patterns):
            hits.append(f"path:{path}")

    if ordered_shas:
        with tempfile.TemporaryFile() as sha_input:
            for sha in ordered_shas:
                sha_input.write(f"{sha}\n".encode("ascii"))
            sha_input.seek(0)
            proc = subprocess.Popen(
                ["git", "cat-file", "--batch"],
                cwd=repo_root,
                stdin=sha_input,
                stdout=subprocess.PIPE,
            )
            assert proc.stdout is not None
            while True:
                header = proc.stdout.readline()
                if not header:
                    break
                parts = header.rstrip(b"\n").split(b" ")
                if len(parts) < 3:
                    continue
                obj_sha = parts[0].decode("ascii")
                obj_type = parts[1]
                size = int(parts[2])
                data = _read_exact(proc.stdout, size)
                _read_exact(proc.stdout, 1)  # trailing newline
                if obj_type != b"blob":
                    continue
                path = sha_to_path.get(obj_sha, "")
                if is_binary(data):
                    if obj_sha.lower() not in approved_images:
                        hits.append(f"binary:{obj_sha}({path})")
                    continue
                text = data.decode("utf-8", errors="replace")
                for lineno, line in enumerate(text.splitlines(), start=1):
                    if matches_any(line, patterns) and not is_allowlisted(path, line, allowlist):
                        hits.append(f"{obj_sha}({path}):{lineno}")
            proc.wait()
            if proc.returncode != 0:
                raise subprocess.CalledProcessError(proc.returncode, proc.args)

    # 4. gitleaks over full history
    hits.extend(_run_gitleaks(["git", "."], cwd=repo_root))

    return hits


def _commit_exists(repo_root: Path, sha: str) -> bool:
    res = subprocess.run(
        ["git", "cat-file", "-e", f"{sha}^{{commit}}"],
        cwd=repo_root,
        capture_output=True,
        check=False,
    )
    return res.returncode == 0


def _parse_diff_tree_raw(raw: bytes) -> list[tuple[str, str, str, str]]:
    """Parse `git diff-tree -r --root -m --raw --no-abbrev --no-commit-id -z` output.

    Returns list of (status, new_mode, new_sha, dst_path).
    """
    tokens = raw.split(b"\x00")
    entries: list[tuple[str, str, str, str]] = []
    idx = 0
    total = len(tokens)
    while idx < total:
        token = tokens[idx]
        idx += 1
        if not token:
            continue
        header = token.decode("utf-8", errors="replace")
        if not header.startswith(":"):
            continue
        fields = header[1:].split()
        if len(fields) < 5:
            continue
        _old_mode, new_mode, _old_sha, new_sha, status = fields[:5]
        if status.startswith(("R", "C")):
            if idx + 1 >= total:
                break
            _src_path = tokens[idx].decode("utf-8", errors="replace")
            dst_path = tokens[idx + 1].decode("utf-8", errors="replace")
            idx += 2
        else:
            if idx >= total:
                break
            dst_path = tokens[idx].decode("utf-8", errors="replace")
            idx += 1
        entries.append((status, new_mode, new_sha, dst_path))
    return entries


def _check_blobs_binary(repo_root: Path, blob_shas: Sequence[str]) -> set[str]:
    """Return the subset of blob_shas whose payloads are binary."""
    unique = list(dict.fromkeys(blob_shas))
    if not unique:
        return set()
    binary_shas: set[str] = set()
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
        while True:
            header = proc.stdout.readline()
            if not header:
                break
            parts = header.rstrip(b"\n").split(b" ")
            if len(parts) < 3:
                continue
            obj_sha = parts[0].decode("ascii")
            obj_type = parts[1]
            size = int(parts[2])
            data = _read_exact(proc.stdout, size)
            _read_exact(proc.stdout, 1)
            if obj_type == b"blob" and is_binary(data):
                binary_shas.add(obj_sha.lower())
        proc.wait()
        if proc.returncode != 0:
            raise subprocess.CalledProcessError(proc.returncode, proc.args)
    return binary_shas


def _scan_pushed_commit(
    repo_root: Path,
    commit: str,
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[str]:
    hits: list[str] = []

    # 1. Commit message
    msg = _git_text(["log", "-1", "--format=%B", commit], repo_root)
    for lineno, line in enumerate(msg.splitlines(), start=1):
        if matches_any(line, patterns):
            hits.append(f"message:{commit}:{lineno}")

    # 2. Added/renamed paths and added/modified binary blobs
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
    candidate_blobs: list[tuple[str, str]] = []
    seen_blob_paths: set[tuple[str, str]] = set()
    for status, new_mode, new_sha, dst_path in entries:
        if status.startswith("D") or _is_zero_sha(new_sha):
            continue
        if status[0] in ("A", "R", "C") and dst_path not in checked_paths:
            checked_paths.add(dst_path)
            if matches_any(dst_path, patterns):
                hits.append(f"path:{commit}:{dst_path}")
        if new_mode != "160000" and (new_sha.lower(), dst_path) not in seen_blob_paths:
            seen_blob_paths.add((new_sha.lower(), dst_path))
            candidate_blobs.append((new_sha.lower(), dst_path))

    binary_shas = _check_blobs_binary(repo_root, [sha for sha, _ in candidate_blobs])
    seen_binary_hits: set[str] = set()
    for blob_sha, dst_path in candidate_blobs:
        if blob_sha in binary_shas and blob_sha not in approved_images:
            hit = f"binary:{commit}:{dst_path}"
            if hit not in seen_binary_hits:
                seen_binary_hits.add(hit)
                hits.append(hit)

    # 3. Added lines in patch
    patch = _git_text(
        [
            "-c",
            "core.quotepath=false",
            "diff-tree",
            "-p",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "-m",
            "--root",
            "--no-commit-id",
            commit,
        ],
        repo_root,
    )
    current_path: str | None = None
    new_lineno: int | None = None
    in_hunk = False
    seen_line_hits: set[tuple[str, int]] = set()

    for line in patch.splitlines():
        if line.startswith("diff --git "):
            in_hunk = False
            current_path = None
            new_lineno = None
            continue
        if not in_hunk:
            if line.startswith("+++ b/"):
                current_path = line[6:]
                continue
            if line == "+++ /dev/null":
                current_path = None
                continue
        if line.startswith("@@ "):
            hunk_match = HUNK_RE.match(line)
            if hunk_match:
                new_lineno = int(hunk_match.group(1))
                in_hunk = True
            continue
        if not in_hunk or current_path is None or new_lineno is None:
            continue
        if line.startswith("+"):
            added = line[1:]
            key = (current_path, new_lineno)
            if (
                key not in seen_line_hits
                and matches_any(added, patterns)
                and not is_allowlisted(current_path, added, allowlist)
            ):
                seen_line_hits.add(key)
                hits.append(f"{commit}:{current_path}:{new_lineno}")
            new_lineno += 1
        elif line.startswith(" "):
            new_lineno += 1
        elif line.startswith(("-", "\\")):
            continue
        else:
            in_hunk = False

    return hits


def scan_push(
    repo_root: Path,
    remote_name: str,
    stdin_lines: Sequence[str],
    patterns: Sequence[re.Pattern[str]],
    allowlist: dict[str, list[str]],
    approved_images: set[str],
) -> list[str]:
    """Scan all commits made newly reachable by a git push."""
    hits: list[str] = []
    commits: list[str] = []
    seen_commits: set[str] = set()

    for raw in stdin_lines:
        parts = raw.strip().split()
        if len(parts) < 4:
            continue
        _local_ref, local_sha, remote_ref, remote_sha = parts[:4]
        if _is_zero_sha(local_sha):
            continue
        if matches_any(remote_ref, patterns):
            hits.append(f"ref:{remote_ref}")
        rev_args = ["rev-list", local_sha, "--not", f"--remotes={remote_name}"]
        if not _is_zero_sha(remote_sha) and _commit_exists(repo_root, remote_sha):
            rev_args.append(remote_sha)
        rev_out = _git_text(rev_args, repo_root)
        for sha in rev_out.splitlines():
            if sha and sha not in seen_commits:
                seen_commits.add(sha)
                commits.append(sha)

    for commit in commits:
        hits.extend(_scan_pushed_commit(repo_root, commit, patterns, allowlist, approved_images))

    return hits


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
    patterns = load_denylist(denylist_path)
    if not patterns:
        print(f"denylist not found: {denylist_path}", file=sys.stderr)
        return 2

    allowlist = load_allowlist(_resolve_allowlist_path())
    repo_root = _find_repo_root(Path.cwd())
    approved_images = load_approved_images(repo_root)

    mode: str = args.mode
    if mode == "tree":
        hits = scan_tree(repo_root, patterns, allowlist)
    elif mode == "history":
        hits = scan_history(repo_root, patterns, allowlist, approved_images)
    elif mode == "push":
        stdin_lines = sys.stdin.read().splitlines()
        hits = scan_push(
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

    for hit in hits:
        print(hit)
    print(f"scan-public: {mode}: {len(hits)} hit(s)", file=sys.stderr)
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
