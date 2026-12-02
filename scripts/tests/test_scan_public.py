"""scan_public.py and pre-push hook: matcher rules, tree/history/push scans, and hook blocking."""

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
SENTINEL_MULTI = "Quentavius Brightwater"


@pytest.fixture(autouse=True)
def isolate_config_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Ensure tests never read ~/.config/shotpocket."""
    monkeypatch.setenv("SHOTPOCKET_ALLOWLIST", str(tmp_path / "no-allowlist.txt"))


@pytest.fixture
def denylist_file(tmp_path: Path) -> Path:
    path = tmp_path / "denylist.txt"
    path.write_text(
        f"# Synthetic test sentinels only\n\n{SENTINEL}\n{SENTINEL_MULTI}\n",
        encoding="utf-8",
    )
    return path


def _git(repo: Path, *args: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=repo,
        env=env,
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


@pytest.mark.parametrize(
    "text",
    [
        "zebulonqx",
        "ZEBULONQX",
        "guest_Zebulonqx",
        "GuestZebulonqx",
        "guestZebulonqx",
        "ZebulonqxSmith",
        "Zebulonqx.md",
        '{"guest": "\\"Zebulonqx\\""}',
        "say hello to Zebulonqx!",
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
    ],
)
def test_matcher_negative_single_word(text: str) -> None:
    assert not scan_public.matches_entry(text, SENTINEL)


@pytest.mark.parametrize(
    "text",
    [
        "Quentavius Brightwater",
        "Quentavius  Brightwater",
        "quentavius  brightwater",
        "guest_Quentavius   Brightwater_list",
        "guestQuentavius  BrightwaterSmith",
    ],
)
def test_matcher_positive_multi_word(text: str) -> None:
    assert scan_public.matches_entry(text, SENTINEL_MULTI)


@pytest.mark.parametrize(
    "text",
    [
        "xquentavius  brightwater",
        "Quentavius  Brightwaterer",
        "QuentaviusBrightwater",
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


def test_tree_mode_clean_and_hits(
    tmp_path: Path,
    denylist_file: Path,
    make_image: MakeImage,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    repo = _init_repo(tmp_path / "repo")
    (repo / "hello.txt").write_text("just normal prose\n", encoding="utf-8")
    make_image(repo / "pic.png")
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

    # Add tracked content hit and tracked path hit.
    (repo / "hello.txt").write_text(f"line 1\nline 2 {SENTINEL_MULTI}\n", encoding="utf-8")
    (repo / f"{SENTINEL}.md").write_text("clean content\n", encoding="utf-8")
    _git(repo, "add", "hello.txt", f"{SENTINEL}.md")
    _git(repo, "commit", "-q", "-m", "add hits")

    assert scan_public.main(["tree"]) == 1
    captured = capsys.readouterr()
    out_lines = captured.out.splitlines()
    assert "hello.txt:2" in out_lines
    assert f"path:{SENTINEL}.md" in out_lines
    assert SENTINEL_MULTI not in captured.out
    assert "scan-public: tree: 2 hit(s)" in captured.err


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


@pytest.mark.skipif(shutil.which("uv") is None, reason="uv not on PATH")
def test_pre_push_hook_end_to_end(
    tmp_path: Path,
    denylist_file: Path,
    make_image: MakeImage,
) -> None:
    bare = tmp_path / "origin.git"
    bare.mkdir()
    _git(bare, "init", "--bare", "-q", "-b", "main")

    clone = tmp_path / "clone"
    _git(tmp_path, "clone", "-q", str(bare), str(clone))
    _git(clone, "config", "user.email", "test@example.com")
    _git(clone, "config", "user.name", "Test User")

    # Copy tracked scanner, hook, and approved-images list into the clone.
    (clone / "scripts" / "hooks").mkdir(parents=True, exist_ok=True)
    shutil.copy2(REPO_ROOT / "scripts" / "scan_public.py", clone / "scripts" / "scan_public.py")
    shutil.copy2(REPO_ROOT / "scripts" / "hooks" / "pre-push", clone / "scripts" / "hooks" / "pre-push")
    shutil.copy2(
        REPO_ROOT / "scripts" / "approved-images.txt",
        clone / "scripts" / "approved-images.txt",
    )
    _git(clone, "config", "core.hooksPath", "scripts/hooks")

    env = os.environ.copy()
    env["SHOTPOCKET_DENYLIST"] = str(denylist_file)
    env["SHOTPOCKET_ALLOWLIST"] = str(tmp_path / "no-allowlist.txt")

    def bare_refs() -> str:
        return _git(bare, "for-each-ref").stdout

    def try_push(*extra: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["git", "push", *extra],
            cwd=clone,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    # (a) A clean commit pushes.
    (clone / "app.txt").write_text("clean initial file\n", encoding="utf-8")
    _git(clone, "add", ".")
    _git(clone, "commit", "-q", "-m", "initial clean commit")
    res_clean = try_push("-u", "origin", "main")
    assert res_clean.returncode == 0, res_clean.stderr
    refs_after_clean = bare_refs()
    assert "refs/heads/main" in refs_after_clean

    # (b) A commit adding the sentinel in lowercase is rejected.
    _git(clone, "checkout", "-q", "-b", "case-lower")
    (clone / "lower.txt").write_text(f"hello {SENTINEL.lower()}\n", encoding="utf-8")
    _git(clone, "add", "lower.txt")
    _git(clone, "commit", "-q", "-m", "add lowercase sentinel")
    res_lower = try_push("origin", "case-lower")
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
    res_add_del = try_push("origin", "add-then-delete")
    assert res_add_del.returncode != 0
    assert bare_refs() == refs_after_clean

    # (d) A commit whose message has ZebulonqxSmith is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-msg")
    (clone / "clean2.txt").write_text("clean content\n", encoding="utf-8")
    _git(clone, "add", "clean2.txt")
    _git(clone, "commit", "-q", "-m", f"notes from {SENTINEL}Smith")
    res_msg = try_push("origin", "bad-msg")
    assert res_msg.returncode != 0
    assert bare_refs() == refs_after_clean

    # (e) An unapproved PNG is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-png")
    make_image(clone / "leak.png", seed=42)
    _git(clone, "add", "leak.png")
    _git(clone, "commit", "-q", "-m", "add unapproved image")
    res_png = try_push("origin", "bad-png")
    assert res_png.returncode != 0
    assert bare_refs() == refs_after_clean

    # (f) JSON-escaped sentinel is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-json")
    (clone / "data.json").write_text(f'{{"note": "\\"{SENTINEL}\\""}}\n', encoding="utf-8")
    _git(clone, "add", "data.json")
    _git(clone, "commit", "-q", "-m", "add json data")
    res_json = try_push("origin", "bad-json")
    assert res_json.returncode != 0
    assert bare_refs() == refs_after_clean

    # (g) Path-only sentinel is rejected.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "bad-path")
    (clone / f"{SENTINEL}.md").write_text("clean body\n", encoding="utf-8")
    _git(clone, "add", f"{SENTINEL}.md")
    _git(clone, "commit", "-q", "-m", "add markdown file")
    res_path = try_push("origin", "bad-path")
    assert res_path.returncode != 0
    assert bare_refs() == refs_after_clean

    # (h) Approved binary pushes cleanly and deleting that branch succeeds.
    _git(clone, "checkout", "-q", "main")
    _git(clone, "checkout", "-q", "-b", "approved-bin")
    shutil.copy2(REPO_ROOT / "assets" / "images" / "favicon.png", clone / "favicon.png")
    _git(clone, "add", "favicon.png")
    _git(clone, "commit", "-q", "-m", "add approved icon")
    res_ok = try_push("origin", "approved-bin")
    assert res_ok.returncode == 0, res_ok.stderr
    assert "refs/heads/approved-bin" in bare_refs()
    res_del = try_push("origin", "--delete", "approved-bin")
    assert res_del.returncode == 0, res_del.stderr
    assert bare_refs() == refs_after_clean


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
