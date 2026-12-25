#!/usr/bin/env python3
"""Fail the build if Warcraft II game data is present in this repository.

This project is a BYOP (bring your own package) shell: the repository and its
history must contain code and our own UI assets only. The script checks the
working tree, known archive hashes and magic bytes, and optionally every blob
reachable from all git refs.

Usage:
    python3 tools/check_no_game_data.py
    python3 tools/check_no_game_data.py --history
"""

import argparse
import hashlib
import subprocess
import sys
from pathlib import Path

from build_pages import REVIEWED_WASM_SHA256, RUNTIME

ROOT = Path(__file__).resolve().parent.parent

SKIP_DIRS = {".git", "node_modules", "local", ".local", "test-results", "__pycache__"}

FORBIDDEN_EXTENSIONS = {
    ".mpq", ".pud", ".smk", ".wav", ".mp3", ".m4a", ".ogg", ".flac",
    ".mp4", ".webm", ".avi", ".bik", ".grp", ".pcx", ".fnt", ".wdf", ".zip",
}

FORBIDDEN_ROOT_DIRS = {"art", "game", "scenarios", "gamesfx", "maps"}

IMAGE_EXTENSIONS = {".png", ".webp", ".jpg", ".jpeg", ".gif", ".ico"}

MAGIC_SIGNATURES = (
    (b"MPQ\x1a", "MPQ archive"),
    (b"SMK2", "Smacker video"),
    (b"SMK4", "Smacker video"),
    (b"RIFF", "RIFF media (WAV/AVI)"),
)

# SHA-256 of the retail archives used by the earlier prototype. Never commit them.
KNOWN_GAME_DATA_SHA256 = {
    "218df4d03797e4f4859801c2bedb6651761d5c3606b69babb0434fefba674610": "War2Dat.mpq",
    "be2e4f85a5ebd2c1a58b0d00c7f67ff673cd9c25b069469c84db205006c6bc36": "War2Patch.mpq",
}

MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_REPO_BYTES = 5 * 1024 * 1024
# Keep the checkout and per-blob limits. Each archived release adds space
# for one engine binary. Restrict all such blobs to the reviewed builds.
PREVIOUS_ENGINES = {
    "615daf7ed619878a2dc18266468948cc85d6272634586d9b84e2f06f124050b3",
    "51ab3dbc3583493d505efbfc8b96368c8287a7b5cdbd8cf2f2c18690ec6d0d46",
}
MAX_HISTORY_BYTES = MAX_REPO_BYTES + len(PREVIOUS_ENGINES) * MAX_FILE_BYTES
# Git retains a full source blob for every revision of the battle UI.
# Count old UTF-8 source revisions separately per file, still scanning each.
ARCHIVED_UI_LIMITS = {
    "play/battle.js": 768 * 1024,
    "play/lib/dune-controls.js": 256 * 1024,
}

violations = []
checked_blobs = set()


def fail(message):
    violations.append(message)


def check_path(relative):
    """Check a repository-relative POSIX path against the policy."""
    path = Path(relative)
    parts = path.parts
    suffix = path.suffix.lower()
    if suffix in FORBIDDEN_EXTENSIONS:
        fail("forbidden extension: " + relative)
    if parts and parts[0].lower() in FORBIDDEN_ROOT_DIRS:
        fail("forbidden game-data directory: " + relative)
    if len(parts) > 2 and parts[0] == "play" and parts[1].lower() in FORBIDDEN_ROOT_DIRS:
        if relative != "play/scenarios/data.js":
            fail("private game resource in play/: " + relative)
    if suffix in IMAGE_EXTENSIONS and parts and parts[0] != "assets":
        fail("image outside assets/: " + relative)


def check_blob(relative, data):
    """Check file contents: size, magic bytes and known game-data hashes."""
    check_path(relative)
    size = len(data)
    if size > MAX_FILE_BYTES:
        fail("file is too large (%d bytes): %s" % (size, relative))
        return
    digest = hashlib.sha256(data).hexdigest()
    if relative == RUNTIME and digest not in PREVIOUS_ENGINES and digest != REVIEWED_WASM_SHA256:
        fail("unreviewed engine binary: " + digest)
    known = KNOWN_GAME_DATA_SHA256.get(digest)
    if known:
        fail("known retail game archive (%s): %s" % (known, relative))
    head = data[:16]
    for signature, label in MAGIC_SIGNATURES:
        if head.startswith(signature):
            fail("%s detected: %s" % (label, relative))
    if head[:8] == b"TYPE" and b"WAR2 MAP" in data[:32]:
        fail("Warcraft II PUD map detected: " + relative)


def walk_worktree():
    total = 0
    files = 0
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(ROOT).as_posix()
        if any(part in SKIP_DIRS for part in Path(relative).parts):
            continue
        total += path.stat().st_size
        files += 1
        check_blob(relative, path.read_bytes())
    if total > MAX_REPO_BYTES:
        fail("working tree is too large: %d bytes (limit %d)" % (total, MAX_REPO_BYTES))
    return files, total


def git(*args, binary=False):
    result = subprocess.run(
        ["git"] + list(args),
        cwd=str(ROOT),
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError("git %s failed: %s" % (" ".join(args), result.stderr.decode("utf-8", "replace")))
    return result.stdout if binary else result.stdout.decode("utf-8", "replace")


def walk_history():
    try:
        listing = git("rev-list", "--objects", "--all")
    except (RuntimeError, FileNotFoundError) as error:
        fail("cannot inspect git history: %s" % error)
        return 0, 0
    blobs = 0
    total = 0
    archived_ui = dict.fromkeys(ARCHIVED_UI_LIMITS, 0)
    current_ui = {path: (ROOT / path).read_bytes() for path in ARCHIVED_UI_LIMITS}
    for line in listing.splitlines():
        parts = line.split(" ", 1)
        sha = parts[0]
        relative = parts[1] if len(parts) > 1 else ""
        if relative:
            check_path(relative)
        if sha in checked_blobs:
            continue
        checked_blobs.add(sha)
        try:
            kind = git("cat-file", "-t", sha).strip()
            size = int(git("cat-file", "-s", sha).strip())
        except (RuntimeError, ValueError):
            continue
        if kind != "blob":
            continue
        if size > MAX_FILE_BYTES:
            fail("history blob is too large (%d bytes): %s %s" % (size, sha[:12], relative))
            continue
        total += size
        blobs += 1
        data = git("cat-file", "blob", sha, binary=True)
        check_blob(relative or sha[:12], data)
        if relative in current_ui and data != current_ui[relative] and b"\0" not in data:
            try:
                data.decode("utf-8")
            except UnicodeDecodeError:
                continue
            archived_ui[relative] += size
    allowance = sum(min(archived_ui[path], cap) for path, cap in ARCHIVED_UI_LIMITS.items())
    limit = MAX_HISTORY_BYTES + allowance
    if total > limit:
        fail(f"all reachable blobs are too large: {total} bytes (limit {limit}, "
             f"including {allowance} for archived battle UI revisions)")
    return blobs, total


def main():
    parser = argparse.ArgumentParser(description="Reject Warcraft II game data in the repository.")
    parser.add_argument("--history", action="store_true", help="also scan every blob reachable from all git refs")
    args = parser.parse_args()

    files, total = walk_worktree()
    mode = "working tree"
    if args.history:
        blobs, history_total = walk_history()
        mode = "working tree + history (%d blobs)" % blobs
        print("history bytes: %d" % history_total)

    if violations:
        print("FAIL: game data guard found %d problem(s):" % len(violations))
        for violation in violations:
            print("  - " + violation)
        print("Nothing here may be committed. Remove the files and retry.")
        return 1

    print("OK: no game data found")
    print("checked: %s" % mode)
    print("files: %d, bytes: %d" % (files, total))
    return 0


if __name__ == "__main__":
    sys.exit(main())
