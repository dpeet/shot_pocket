"""scan_public.py and pre-push hook: matcher rules, tree/history/push scans, and hook blocking."""

import io
import os
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest
import scan_public

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
MakeImage = Callable[..., Path]

SENTINEL = "Zebulonqx"
SENTINEL_MULTI = "Quorvia Plinth"


@pytest.fixture(autouse=True)
def isolate_config_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Ensure tests never read ~/.config/shotpocket or inherit redaction env."""
    monkeypatch.setenv("SHOTPOCKET_ALLOWLIST", str(tmp_path / "no-allowlist.txt"))
    monkeypatch.delenv("SCAN_PUBLIC_REDACT", raising=False)


@pytest.fixture
def denylist_file(tmp_path: Path) -> Path:
    path = tmp_path / "denylist.txt"
    path.write_text(
        f"# Synthetic test sentinels only\n\n{SENTINEL}\n{SENTINEL_MULTI}\n",
        encoding="utf-8",
    )
    return path


def _git(
    repo: Path,
    *args: str,
    env: dict[str, str] | None = None,
    input_text: str | None = None,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=repo,
        env=env,
        input=input_text,
        capture_output=True,
        text=True,
        check=True,
    )


def _init_repo(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    _git(path, "init", "-q", "-b", "main")
    _git(path, "config", "user.email", "test@example.com")
    _git(path, "config", "user.name", "Test User")
    return path


def _setup_hook_clone(
    tmp_path: Path,
    denylist_file: Path,
) -> tuple[Path, Path, dict[str, str]]:
    """Create a bare origin and a clone wired to the real pre-push hook, with clean main pushed."""
    bare = tmp_path / "origin.git"
    bare.mkdir()
    _git(bare, "init", "--bare", "-q", "-b", "main")

    clone = tmp_path / "clone"
    _git(tmp_path, "clone", "-q", str(bare), str(clone))
    _git(clone, "config", "user.email", "test@example.com")
    _git(clone, "config", "user.name", "Test User")

    (clone / "scripts" / "hooks").mkdir(parents=True, exist_ok=True)
    shutil.copy2(REPO_ROOT / "scripts" / "scan_public.py", clone / "scripts" / "scan_public.py")
    shutil.copy2(
        REPO_ROOT / "scripts" / "hooks" / "pre-push",
        clone / "scripts" / "hooks" / "pre-push",
    )
    shutil.copy2(
        REPO_ROOT / "scripts" / "approved-images.txt",
        clone / "scripts" / "approved-images.txt",
    )
    _git(clone, "config", "core.hooksPath", "scripts/hooks")

    env = os.environ.copy()
    env["SHOTPOCKET_DENYLIST"] = str(denylist_file)
    env["SHOTPOCKET_ALLOWLIST"] = str(tmp_path / "no-allowlist.txt")
    env.pop("SCAN_PUBLIC_REDACT", None)

    (clone / "app.txt").write_text("clean initial file\n", encoding="utf-8")
    _git(clone, "add", ".")
    _git(clone, "commit", "-q", "-m", "initial clean commit")
    res = subprocess.run(
        ["git", "push", "-u", "origin", "main"],
        cwd=clone,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, res.stderr
    return bare, clone, env


def _try_push(
    clone: Path,
    env: dict[str, str],
    *extra: str,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "push", *extra],
        cwd=clone,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


@pytest.mark.parametrize(
    "text",
    [
        "zebulonqx",
        "ZEBULONQX",
        "guest_Zebulonqx",
        "GuestZebulonqx",
        "guestZebulonqx",
        "ZebulonqxSmith",
        "ZebulonqxEsquire",
        "Zebulonqx.md",
        '{"guest": "\\"Zebulonqx\\""}',
        "say hello to Zebulonqx!",
        "Zebulonqxs",
        "ZEBULONQXS",
        "Zebulonqxes",
        "ZEBULONQXES",
        "Zebulonqx's",
        "ZEBULONQX'S",
        "ZebulonqxsList",
        "ZebulonqxesList",
    ],
)
def test_matcher_positive_single_word(text: str) -> None:
    assert scan_public.matches_entry(text, SENTINEL)


@pytest.mark.parametrize(
    "text",
    [
        "Zebulonqxer",
        "xzebulonqx",
        "XZEBULONQX",
        "9Zebulonqx",
        "Zebulonqx9",
        "clean text only",
        "Zebulonqxss",
        "Zebulonqxser",
        "Zebulonqxess",
        "Zebulonqxes2",
        "xzebulonqxs",
        "XZEBULONQXS",
    ],
)
def test_matcher_negative_single_word(text: str) -> None:
    assert not scan_public.matches_entry(text, SENTINEL)


@pytest.mark.parametrize(
    "text",
    [
        "Quorvia Plinth",
        "Quorvia  Plinth",
        "quorvia  plinth",
        "guest_Quorvia   Plinth_list",
        "guestQuorvia  PlinthSmith",
        "quorvia-plinth",
        "Quorvia_Plinth",
        "Quorvia.Plinth",
        "Quorvia+Plinth",
        "Quorvia%20Plinth",
        "QuorviaPlinth",
        "quorviaplinth",
        "QuorviaPlinths",
        "quorvia-plinth's",
        "Quorvia_Plinthes",
        "QuorviaPlinthSmith",
    ],
)
def test_matcher_positive_multi_word(text: str) -> None:
    assert scan_public.matches_entry(text, SENTINEL_MULTI)


@pytest.mark.parametrize(
    "text",
    [
        "xquorvia  plinth",
        "Quorvia  Plinther",
        "xquorvia-plinth",
        "xquorviaplinth",
        "QuorviaPlinther",
        "QuorviaPlinthss",
    ],
)
def test_matcher_negative_multi_word(text: str) -> None:
    assert not scan_public.matches_entry(text, SENTINEL_MULTI)


def test_missing_or_empty_denylist_exits_2(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "readme.txt").write_text("clean\n", encoding="utf-8")
    _git(repo, "add", "readme.txt")
    _git(repo, "commit", "-q", "-m", "initial")

    missing = tmp_path / "missing-denylist.txt"
    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(missing))
    assert scan_public.main(["tree"]) == 2
    assert f"denylist not found: {missing}" in capsys.readouterr().err

    empty = tmp_path / "empty-denylist.txt"
    empty.write_text("# comment only\n\n", encoding="utf-8")
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(empty))
    assert scan_public.main(["tree"]) == 2
    assert f"denylist not found: {empty}" in capsys.readouterr().err


def test_loader_strips_bom_and_rejects_malformed_configs(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "notes.txt").write_text(
        f"keep-me {SENTINEL}\nreject-me {SENTINEL}\n",
        encoding="utf-8",
    )
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "init")

    # UTF-8 BOM on first line of both denylist and allowlist must not corrupt line 1.
    bom_deny = tmp_path / "bom-denylist.txt"
    bom_deny.write_bytes(f"\ufeff{SENTINEL}\n".encode())
    bom_allow = tmp_path / "bom-allowlist.txt"
    bom_allow.write_bytes(b"\xef\xbb\xbfnotes.txt:keep-me\n")

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(bom_deny))
    monkeypatch.setenv("SHOTPOCKET_ALLOWLIST", str(bom_allow))

    rc = scan_public.main(["tree"])
    captured = capsys.readouterr()
    assert rc == 1
    out_lines = captured.out.splitlines()
    assert "notes.txt:1" not in out_lines
    assert "notes.txt:2" in out_lines

    # Inline '#' after non-space text exits 2 naming the line number.
    inline_hash = tmp_path / "inline-hash.txt"
    inline_hash.write_text(
        f"# header comment\n\n{SENTINEL} # inline comment\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(inline_hash))
    assert scan_public.main(["tree"]) == 2
    assert ":3:" in capsys.readouterr().err

    # Double-quoted entry exits 2 naming the line number.
    dquoted = tmp_path / "dquoted.txt"
    dquoted.write_text(f'# header\n"{SENTINEL}"\n', encoding="utf-8")
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(dquoted))
    assert scan_public.main(["tree"]) == 2
    assert ":2:" in capsys.readouterr().err

    # Single-quoted entry exits 2 naming the line number.
    squoted = tmp_path / "squoted.txt"
    squoted.write_text(f"# header\n{SENTINEL}\n'{SENTINEL_MULTI}'\n", encoding="utf-8")
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(squoted))
    assert scan_public.main(["tree"]) == 2
    assert ":3:" in capsys.readouterr().err

    # Allowlist line with empty substring (`path:`) exits 2.
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(bom_deny))
    bad_allow = tmp_path / "bad-allowlist.txt"
    bad_allow.write_text("# comment\nnotes.txt:\n", encoding="utf-8")
    monkeypatch.setenv("SHOTPOCKET_ALLOWLIST", str(bad_allow))
    assert scan_public.main(["tree"]) == 2
    assert ":2:" in capsys.readouterr().err


def test_allowlist_suppresses_only_matching_path_and_line(
    tmp_path: Path,
    denylist_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "notes.txt").write_text(
        f"approved line: {SENTINEL} keep-me\n"
        f"unapproved line: {SENTINEL} reject-me\n",
        encoding="utf-8",
    )
    (repo / "other.txt").write_text(
        f"different path: {SENTINEL} keep-me\n",
        encoding="utf-8",
    )
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "add notes")

    allowlist = tmp_path / "allowlist.txt"
    allowlist.write_text("# comment\nnotes.txt:keep-me\n", encoding="utf-8")

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))
    monkeypatch.setenv("SHOTPOCKET_ALLOWLIST", str(allowlist))

    rc = scan_public.main(["tree"])
    captured = capsys.readouterr()
    assert rc == 1
    out_lines = captured.out.splitlines()
    assert "notes.txt:1" not in out_lines
    assert "notes.txt:2" in out_lines
    assert "other.txt:1" in out_lines
    assert SENTINEL not in captured.out
    assert SENTINEL.lower() not in captured.out.lower()
    assert "scan-public: tree: 2 hit(s)" in captured.err


def test_tree_mode_clean_hits_and_unapproved_binary(
    tmp_path: Path,
    denylist_file: Path,
    make_image: MakeImage,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "hello.txt").write_text("just normal prose\n", encoding="utf-8")
    approved_png = make_image(repo / "pic.png", seed=1)
    approved_sha = _git(repo, "hash-object", str(approved_png)).stdout.strip()
    (repo / "scripts").mkdir(parents=True, exist_ok=True)
    (repo / "scripts" / "approved-images.txt").write_text(
        f"{approved_sha} # pic.png\n",
        encoding="utf-8",
    )
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "clean init")
    # Untracked private file must not be scanned by tree mode.
    (repo / "private.txt").write_text(f"untracked {SENTINEL}\n", encoding="utf-8")

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))

    assert scan_public.main(["tree"]) == 0
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "scan-public: tree: 0 hit(s)" in captured.err

    # Add tracked content hit, tracked path hit, and an unapproved binary.
    (repo / "hello.txt").write_text(f"line 1\nline 2 {SENTINEL_MULTI}\n", encoding="utf-8")
    (repo / f"{SENTINEL}.md").write_text("clean content\n", encoding="utf-8")
    make_image(repo / "unapproved.png", seed=2)
    _git(repo, "add", "hello.txt", f"{SENTINEL}.md", "unapproved.png")
    _git(repo, "commit", "-q", "-m", "add hits")

    assert scan_public.main(["tree"]) == 1
    captured = capsys.readouterr()
    out_lines = captured.out.splitlines()
    assert "hello.txt:2" in out_lines
    assert f"path:{SENTINEL}.md" in out_lines
    assert "binary:unapproved.png" in out_lines
    assert SENTINEL_MULTI not in captured.out
    assert "scan-public: tree: 3 hit(s)" in captured.err


def test_history_mode_catches_all_leak_vectors_and_unapproved_binary(
    tmp_path: Path,
    denylist_file: Path,
    make_image: MakeImage,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")

    # Approved binary: record its blob SHA in scripts/approved-images.txt.
    approved_png = make_image(repo / "assets" / "approved.png", seed=1)
    approved_sha = _git(repo, "hash-object", str(approved_png)).stdout.strip()
    (repo / "scripts").mkdir(parents=True, exist_ok=True)
    (repo / "scripts" / "approved-images.txt").write_text(
        f"{approved_sha} # assets/approved.png\n",
        encoding="utf-8",
    )
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "initial clean commit")

    # 1. File with sentinel that is later deleted.
    secret_file = repo / "ephemeral.txt"
    secret_file.write_text(f"line 1\nhello {SENTINEL}\n", encoding="utf-8")
    _git(repo, "add", "ephemeral.txt")
    _git(repo, "commit", "-q", "-m", "add ephemeral")
    ephemeral_blob = _git(repo, "rev-parse", "HEAD:ephemeral.txt").stdout.strip()
    _git(repo, "rm", "-q", "ephemeral.txt")
    _git(repo, "commit", "-q", "-m", "delete ephemeral")

    # 2. Sentinel in path name only (clean file content).
    path_only = f"docs/{SENTINEL}_notes.txt"
    (repo / path_only).parent.mkdir(parents=True, exist_ok=True)
    (repo / path_only).write_text("completely clean body\n", encoding="utf-8")
    _git(repo, "add", path_only)
    _git(repo, "commit", "-q", "-m", "add path-only file")

    # 3. Sentinel in commit message only.
    (repo / "clean.txt").write_text("clean\n", encoding="utf-8")
    _git(repo, "add", "clean.txt")
    _git(repo, "commit", "-q", "-m", f"update for {SENTINEL_MULTI}")
    msg_commit = _git(repo, "rev-parse", "HEAD").stdout.strip()

    # 4. Unapproved binary.
    make_image(repo / "unapproved.png", seed=2)
    _git(repo, "add", "unapproved.png")
    _git(repo, "commit", "-q", "-m", "add unapproved binary")
    unapproved_blob = _git(repo, "rev-parse", "HEAD:unapproved.png").stdout.strip()

    # 5. Sentinel in a ref name.
    bad_branch = f"feature-{SENTINEL.lower()}"
    _git(repo, "branch", bad_branch)

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))

    rc = scan_public.main(["history"])
    captured = capsys.readouterr()
    assert rc == 1
    out_lines = captured.out.splitlines()

    assert f"{ephemeral_blob}(ephemeral.txt):2" in out_lines
    assert f"path:{path_only}" in out_lines
    assert f"message:{msg_commit}:1" in out_lines
    assert f"ref:refs/heads/{bad_branch}" in out_lines
    assert f"binary:{unapproved_blob}(unapproved.png)" in out_lines
    assert not any(approved_sha in line for line in out_lines)
    assert "scan-public: history: 5 hit(s)" in captured.err


def test_history_mode_tagged_blob_empty_path_tag_message_and_identities(
    tmp_path: Path,
    denylist_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")

    # Blob committed at two tree paths AND directly tagged so rev-list lists it with empty path.
    content = f"first line\nsecret {SENTINEL}\n"
    (repo / "alpha.txt").write_text(content, encoding="utf-8")
    (repo / "beta.txt").write_text(content, encoding="utf-8")
    _git(repo, "add", "alpha.txt", "beta.txt")
    _git(repo, "commit", "-q", "-m", "add twin files")
    twin_blob = _git(repo, "rev-parse", "HEAD:alpha.txt").stdout.strip()
    _git(repo, "tag", "direct-blob-tag", twin_blob)

    # Orphan blob never in any tree, pointed to only by a tag.
    orphan_blob = _git(
        repo,
        "hash-object",
        "-w",
        "--stdin",
        input_text=f"orphan {SENTINEL}\n",
    ).stdout.strip()
    _git(repo, "tag", "orphan-blob-tag", orphan_blob)

    # Annotated tag with sentinel in tag message pointing to clean commit.
    (repo / "clean.txt").write_text("clean\n", encoding="utf-8")
    _git(repo, "add", "clean.txt")
    _git(repo, "commit", "-q", "-m", "clean commit for tag")
    _git(repo, "tag", "-a", "v1.0", "-m", f"release notes for {SENTINEL_MULTI}")
    tag_sha = _git(repo, "rev-parse", "v1.0").stdout.strip()

    # Commits with sentinel in author name, author email, committer name, committer email.
    id_commits: list[str] = []
    id_cases = [
        {"GIT_AUTHOR_NAME": SENTINEL, "GIT_AUTHOR_EMAIL": "a@example.com"},
        {"GIT_AUTHOR_NAME": "Clean", "GIT_AUTHOR_EMAIL": f"{SENTINEL.lower()}@example.com"},
        {"GIT_COMMITTER_NAME": SENTINEL_MULTI, "GIT_COMMITTER_EMAIL": "c@example.com"},
        {"GIT_COMMITTER_NAME": "Clean", "GIT_COMMITTER_EMAIL": "quorvia-plinth@example.com"},
    ]
    for idx, overrides in enumerate(id_cases):
        env = os.environ.copy()
        env.update(
            {
                "GIT_AUTHOR_NAME": "Test User",
                "GIT_AUTHOR_EMAIL": "test@example.com",
                "GIT_COMMITTER_NAME": "Test User",
                "GIT_COMMITTER_EMAIL": "test@example.com",
            }
        )
        env.update(overrides)
        fname = f"id-{idx}.txt"
        (repo / fname).write_text("clean body\n", encoding="utf-8")
        _git(repo, "add", fname)
        _git(repo, "commit", "-q", "-m", f"clean msg {idx}", env=env)
        id_commits.append(_git(repo, "rev-parse", "HEAD").stdout.strip())

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))

    rc = scan_public.main(["history"])
    captured = capsys.readouterr()
    assert rc == 1
    out_lines = captured.out.splitlines()

    assert f"{twin_blob}(alpha.txt):2" in out_lines
    assert f"{twin_blob}(beta.txt):2" in out_lines
    assert f"{orphan_blob}():1" in out_lines
    assert f"tag:{tag_sha}:1" in out_lines
    for sha in id_commits:
        assert f"identity:{sha}" in out_lines


def test_redaction_prints_only_per_type_counts(
    tmp_path: Path,
    denylist_file: Path,
    make_image: MakeImage,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "secret.txt").write_text(f"hello {SENTINEL}\n", encoding="utf-8")
    (repo / f"{SENTINEL}_dir.txt").write_text("clean\n", encoding="utf-8")
    make_image(repo / "unapproved.png", seed=7)
    _git(repo, "add", ".")
    id_env = os.environ.copy()
    id_env["GIT_AUTHOR_NAME"] = SENTINEL
    id_env["GIT_AUTHOR_EMAIL"] = "a@example.com"
    id_env["GIT_COMMITTER_NAME"] = "Test User"
    id_env["GIT_COMMITTER_EMAIL"] = "test@example.com"
    _git(repo, "commit", "-q", "-m", f"commit for {SENTINEL}", env=id_env)
    commit_sha = _git(repo, "rev-parse", "HEAD").stdout.strip()
    bad_branch = f"branch-{SENTINEL.lower()}"
    _git(repo, "branch", bad_branch)
    _git(repo, "tag", "-a", "v1", "-m", f"tagged {SENTINEL}")

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))
    monkeypatch.setenv("SCAN_PUBLIC_REDACT", "1")

    rc = scan_public.main(["history"])
    captured = capsys.readouterr()
    assert rc == 1
    out_lines = captured.out.splitlines()
    assert out_lines == [
        "binary: 1",
        "blob: 1",
        "identity: 1",
        "message: 1",
        "path: 1",
        "ref: 1",
        "tag: 1",
    ]
    combined = captured.out + captured.err
    for forbidden in (
        "secret.txt",
        f"{SENTINEL}_dir.txt",
        "unapproved.png",
        bad_branch,
        commit_sha,
        SENTINEL,
        SENTINEL.lower(),
    ):
        assert forbidden not in combined

    # Tree mode with SCAN_PUBLIC_REDACT=1 also prints only per-type counts.
    rc_tree = scan_public.main(["tree"])
    captured_tree = capsys.readouterr()
    assert rc_tree == 1
    assert captured_tree.out.splitlines() == [
        "binary: 1",
        "blob: 1",
        "path: 1",
    ]
    combined_tree = captured_tree.out + captured_tree.err
    assert "secret.txt" not in combined_tree
    assert "unapproved.png" not in combined_tree


@pytest.mark.skipif(shutil.which("uv") is None, reason="uv not on PATH")
def test_pre_push_hook_end_to_end(
    tmp_path: Path,
    denylist_file: Path,
    make_image: MakeImage,
) -> None:
    bare, clone, env = _setup_hook_clone(tmp_path, denylist_file)

    def bare_refs() -> str:
        return _git(bare, "for-each-ref").stdout

    refs_after_clean = bare_refs()
    assert "refs/heads/main" in refs_after_clean

    # (b) A commit adding the sentinel in lowercase is rejected.
    _git(clone, "checkout", "-q", "-b", "case-lower")
    (clone / "lower.txt").write_text(f"hello {SENTINEL.lower()}\n", encoding="utf-8")
    _git(clone, "add", "lower.txt")
    _git(clone, "commit", "-q", "-m", "add lowercase sentinel")
    res_lower = _try_push(clone, env, "origin", "case-lower")
    assert res_lower.returncode != 0
    assert "--no-verify" in res_lower.stderr
    assert bare_refs() == refs_after_clean

    # (c) A branch where commit 1 adds guest_Zebulonqx and commit 2 deletes it is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "add-then-delete")
    (clone / "temp.txt").write_text(f"const x = 'guest_{SENTINEL}';\n", encoding="utf-8")
    _git(clone, "add", "temp.txt")
    _git(clone, "commit", "-q", "-m", "commit 1 adds sentinel")
    _git(clone, "rm", "-q", "temp.txt")
    _git(clone, "commit", "-q", "-m", "commit 2 deletes sentinel")
    res_add_del = _try_push(clone, env, "origin", "add-then-delete")
    assert res_add_del.returncode != 0
    assert bare_refs() == refs_after_clean

    # (d) A commit whose message has ZebulonqxSmith is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-msg")
    (clone / "clean2.txt").write_text("clean content\n", encoding="utf-8")
    _git(clone, "add", "clean2.txt")
    _git(clone, "commit", "-q", "-m", f"notes from {SENTINEL}Smith")
    res_msg = _try_push(clone, env, "origin", "bad-msg")
    assert res_msg.returncode != 0
    assert bare_refs() == refs_after_clean

    # (e) An unapproved PNG is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-png")
    make_image(clone / "leak.png", seed=42)
    _git(clone, "add", "leak.png")
    _git(clone, "commit", "-q", "-m", "add unapproved image")
    res_png = _try_push(clone, env, "origin", "bad-png")
    assert res_png.returncode != 0
    assert bare_refs() == refs_after_clean

    # (f) JSON-escaped sentinel is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-json")
    (clone / "data.json").write_text(f'{{"note": "\\"{SENTINEL}\\""}}\n', encoding="utf-8")
    _git(clone, "add", "data.json")
    _git(clone, "commit", "-q", "-m", "add json data")
    res_json = _try_push(clone, env, "origin", "bad-json")
    assert res_json.returncode != 0
    assert bare_refs() == refs_after_clean

    # (g) Path-only sentinel is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-path")
    (clone / f"{SENTINEL}.md").write_text("clean body\n", encoding="utf-8")
    _git(clone, "add", f"{SENTINEL}.md")
    _git(clone, "commit", "-q", "-m", "add markdown file")
    res_path = _try_push(clone, env, "origin", "bad-path")
    assert res_path.returncode != 0
    assert bare_refs() == refs_after_clean

    # (h) Approved binary pushes cleanly and deleting that branch succeeds.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "approved-bin")
    shutil.copy2(REPO_ROOT / "assets" / "images" / "favicon.png", clone / "favicon.png")
    _git(clone, "add", "favicon.png")
    _git(clone, "commit", "-q", "-m", "add approved icon")
    res_ok = _try_push(clone, env, "origin", "approved-bin")
    assert res_ok.returncode == 0, res_ok.stderr
    assert "refs/heads/approved-bin" in bare_refs()
    res_del = _try_push(clone, env, "origin", "--delete", "approved-bin")
    assert res_del.returncode == 0, res_del.stderr
    assert bare_refs() == refs_after_clean


@pytest.mark.skipif(shutil.which("uv") is None, reason="uv not on PATH")
def test_pre_push_blocks_diff_parser_bypasses(
    tmp_path: Path,
    denylist_file: Path,
) -> None:
    """Reproduce all three diff-tree -p bypasses and verify push mode now fails closed."""
    bare, clone, env = _setup_hook_clone(tmp_path, denylist_file)
    refs_initial = _git(bare, "for-each-ref").stdout

    # 1. Filenames with quote, backslash, or tab (git diff -p quotes them as `+++ "b/..."`).
    for idx, fname in enumerate(('has"quote.txt', "has\\backslash.txt", "has\ttab.txt")):
        branch = f"special-name-{idx}"
        _git(clone, "checkout", "-q", "main")
        _git(clone, "checkout", "-q", "-b", branch)
        (clone / fname).write_text(f"line 1\nline 2 {SENTINEL}\n", encoding="utf-8")
        _git(clone, "add", "--", fname)
        _git(clone, "commit", "-q", "-m", f"add special filename {idx}")
        commit_sha = _git(clone, "rev-parse", "HEAD").stdout.strip()
        res = _try_push(clone, env, "origin", branch)
        assert res.returncode != 0, f"expected push to fail for {fname!r}"
        assert f"{commit_sha}:{fname}:2" in res.stdout + res.stderr
        assert _git(bare, "for-each-ref").stdout == refs_initial

    # 2. .gitattributes `-diff` and `binary` suppress diff -p hunks.
    for idx, attr in enumerate(("*.txt -diff\n", "*.txt binary\n")):
        branch = f"gitattributes-{idx}"
        _git(clone, "checkout", "-q", "main")
        _git(clone, "checkout", "-q", "-b", branch)
        (clone / ".gitattributes").write_text(attr, encoding="utf-8")
        (clone / "masked.txt").write_text(f"hidden {SENTINEL}\n", encoding="utf-8")
        _git(clone, "add", ".gitattributes", "masked.txt")
        _git(clone, "commit", "-q", "-m", f"add masked file {idx}")
        commit_sha = _git(clone, "rev-parse", "HEAD").stdout.strip()
        res = _try_push(clone, env, "origin", branch)
        assert res.returncode != 0, f"expected push to fail for .gitattributes {attr!r}"
        assert f"{commit_sha}:masked.txt:1" in res.stdout + res.stderr
        assert _git(bare, "for-each-ref").stdout == refs_initial

    # 3. Form feed, lone CR, \x1c, and U+2028 inside an added line broke splitlines hunk parsing.
    for idx, sep_char in enumerate(("\x0c", "\r", "\x1c", "\u2028")):
        branch = f"ctrl-char-{idx}"
        _git(clone, "checkout", "-q", "main")
        _git(clone, "checkout", "-q", "-b", branch)
        payload = f"ok prefix{sep_char}secret {SENTINEL}\n"
        (clone / "ctrl.txt").write_bytes(payload.encode("utf-8"))
        _git(clone, "add", "ctrl.txt")
        _git(clone, "commit", "-q", "-m", f"add ctrl char {idx}")
        commit_sha = _git(clone, "rev-parse", "HEAD").stdout.strip()
        res = _try_push(clone, env, "origin", branch)
        assert res.returncode != 0, f"expected push to fail for separator {sep_char!r}"
        assert f"{commit_sha}:ctrl.txt:1" in res.stdout + res.stderr
        assert _git(bare, "for-each-ref").stdout == refs_initial

    # 4. Type-changed entry (regular file replaced by symlink containing sentinel target).
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "type-change")
    (clone / "app.txt").unlink()
    os.symlink(f"target_{SENTINEL}", clone / "app.txt")
    _git(clone, "add", "app.txt")
    _git(clone, "commit", "-q", "-m", "replace file with symlink")
    res_type = _try_push(clone, env, "origin", "type-change")
    assert res_type.returncode != 0
    assert _git(bare, "for-each-ref").stdout == refs_initial

    # 5. Renamed entry with diff.renames=true scans full new blob and dst path.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "renamed-entry")
    _git(clone, "config", "diff.renames", "true")
    (clone / "app.txt").rename(clone / "renamed.txt")
    (clone / "renamed.txt").write_text(f"clean initial file\nadded {SENTINEL}\n", encoding="utf-8")
    _git(clone, "add", "-A")
    _git(clone, "commit", "-q", "-m", "rename and modify")
    rename_sha = _git(clone, "rev-parse", "HEAD").stdout.strip()
    res_rename = _try_push(clone, env, "origin", "renamed-entry")
    assert res_rename.returncode != 0
    assert f"{rename_sha}:renamed.txt:2" in res_rename.stdout + res_rename.stderr
    assert _git(bare, "for-each-ref").stdout == refs_initial


@pytest.mark.skipif(shutil.which("uv") is None, reason="uv not on PATH")
def test_pre_push_tags_identity_and_stale_remote_tracking_ref(
    tmp_path: Path,
    denylist_file: Path,
) -> None:
    """Reproduce tag, identity, and stale refs/remotes/* bypasses via the real pre-push hook."""
    bare, clone, env = _setup_hook_clone(tmp_path, denylist_file)
    refs_initial = _git(bare, "for-each-ref").stdout

    # 1. Annotated tag with sentinel in tag message pointing to already-pushed clean commit.
    _git(clone, "tag", "-a", "v1-bad-msg", "-m", f"release for {SENTINEL_MULTI}")
    tag_sha = _git(clone, "rev-parse", "v1-bad-msg").stdout.strip()
    res_tag_msg = _try_push(clone, env, "origin", "refs/tags/v1-bad-msg")
    assert res_tag_msg.returncode != 0
    assert f"tag:{tag_sha}:1" in res_tag_msg.stdout + res_tag_msg.stderr
    assert _git(bare, "for-each-ref").stdout == refs_initial

    # 2. Lightweight tag pointing directly to a blob is rejected (tag-target:<ref>).
    clean_blob = _git(clone, "rev-parse", "HEAD:app.txt").stdout.strip()
    _git(clone, "tag", "blob-lightweight", clean_blob)
    res_blob_lt = _try_push(clone, env, "origin", "refs/tags/blob-lightweight")
    assert res_blob_lt.returncode != 0
    assert "tag-target:refs/tags/blob-lightweight" in res_blob_lt.stdout + res_blob_lt.stderr
    assert _git(bare, "for-each-ref").stdout == refs_initial

    # 3. Annotated tag pointing directly to a blob is rejected (tag-target:<ref>).
    _git(clone, "tag", "-a", "blob-annotated", "-m", "clean tag msg", clean_blob)
    res_blob_at = _try_push(clone, env, "origin", "refs/tags/blob-annotated")
    assert res_blob_at.returncode != 0
    assert "tag-target:refs/tags/blob-annotated" in res_blob_at.stdout + res_blob_at.stderr
    assert _git(bare, "for-each-ref").stdout == refs_initial

    # 4. Clean annotated tag pointing to clean commit pushes cleanly.
    _git(clone, "tag", "-a", "v1-clean", "-m", "clean release tag")
    res_tag_ok = _try_push(clone, env, "origin", "refs/tags/v1-clean")
    assert res_tag_ok.returncode == 0, res_tag_ok.stderr
    refs_after_tag = _git(bare, "for-each-ref").stdout
    assert "refs/tags/v1-clean" in refs_after_tag

    # 5. Sentinel in author/committer identity is rejected even with clean files and message.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-identity")
    (clone / "clean-id.txt").write_text("clean content\n", encoding="utf-8")
    _git(clone, "add", "clean-id.txt")
    id_env = os.environ.copy()
    id_env["GIT_AUTHOR_NAME"] = "Clean Author"
    id_env["GIT_AUTHOR_EMAIL"] = f"{SENTINEL.lower()}@example.com"
    id_env["GIT_COMMITTER_NAME"] = "Test User"
    id_env["GIT_COMMITTER_EMAIL"] = "test@example.com"
    _git(clone, "commit", "-q", "-m", "clean message", env=id_env)
    id_commit = _git(clone, "rev-parse", "HEAD").stdout.strip()
    res_id = _try_push(clone, env, "origin", "bad-identity")
    assert res_id.returncode != 0
    assert f"identity:{id_commit}" in res_id.stdout + res_id.stderr
    assert _git(bare, "for-each-ref").stdout == refs_after_tag

    # 6. Stale local refs/remotes/origin/x pointing at a sentinel commit no longer hides it.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "stale-remote-bypass")
    (clone / "sneaky.txt").write_text(f"hidden via stale ref: {SENTINEL}\n", encoding="utf-8")
    _git(clone, "add", "sneaky.txt")
    _git(clone, "commit", "-q", "-m", "add sneaky sentinel")
    sentinel_commit = _git(clone, "rev-parse", "HEAD").stdout.strip()
    _git(clone, "update-ref", "refs/remotes/origin/x", sentinel_commit)
    res_stale = _try_push(clone, env, "origin", "stale-remote-bypass")
    assert res_stale.returncode != 0
    assert f"{sentinel_commit}:sneaky.txt:1" in res_stale.stdout + res_stale.stderr
    assert _git(bare, "for-each-ref").stdout == refs_after_tag

    # 7. Push mode with SCAN_PUBLIC_REDACT=1 prints only per-type counts and no paths or refs.
    redact_env = env.copy()
    redact_env["SCAN_PUBLIC_REDACT"] = "1"
    res_redact = _try_push(clone, redact_env, "origin", "stale-remote-bypass")
    assert res_redact.returncode != 0
    assert "blob: 1" in res_redact.stdout + res_redact.stderr
    assert "sneaky.txt" not in res_redact.stdout + res_redact.stderr
    assert sentinel_commit not in res_redact.stdout + res_redact.stderr
    assert _git(bare, "for-each-ref").stdout == refs_after_tag


def test_push_ls_remote_failure_exits_2(
    tmp_path: Path,
    denylist_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "clean.txt").write_text("clean\n", encoding="utf-8")
    _git(repo, "add", "clean.txt")
    _git(repo, "commit", "-q", "-m", "init")
    head_sha = _git(repo, "rev-parse", "HEAD").stdout.strip()

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))
    monkeypatch.setattr(
        scan_public.sys,
        "stdin",
        io.StringIO(f"refs/heads/main {head_sha} refs/heads/main {'0' * 40}\n"),
    )

    rc = scan_public.main(["push", "nonexistent-remote"])
    err = capsys.readouterr().err
    assert rc == 2
    assert "ls-remote" in err


def test_gitleaks_absent_warns_and_continues(
    tmp_path: Path,
    denylist_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "clean.txt").write_text("nothing secret\n", encoding="utf-8")
    _git(repo, "add", "clean.txt")
    _git(repo, "commit", "-q", "-m", "clean")

    monkeypatch.chdir(repo)
    monkeypatch.setenv("SHOTPOCKET_DENYLIST", str(denylist_file))
    monkeypatch.setattr(shutil, "which", lambda _name: None)

    assert scan_public.main(["tree"]) == 0
    err = capsys.readouterr().err
    assert "gitleaks not installed" in err
    assert "scan-public: tree: 0 hit(s)" in err
