#!/usr/bin/env python3
"""Resolve a conflicted dependency-bump merge or cherry-pick by re-applying the PR's own edits.

    reapply-pr-lines.py <their-ref> [--base <commit>]

Run inside a repository that is mid-merge (`git merge --no-ff <their-ref>`,
`git merge --squash <their-ref>`), mid-cherry-pick (`git cherry-pick <commit>`), or after
`git diff <base> <their-ref> | git apply --3way`, and stopped with conflicts. For every conflicted file it takes OUR
side, then applies each `-old` / `+new` line pair that the PR changed. That is the exact edit a
version-bump PR made (a property, a tag, a pin), replayed on top of the other bumps already in
the sweep branch. Each repaired file is staged; finish with `git commit --no-edit` (or
`git cherry-pick --continue`); after `git merge --squash` or `git apply`, commit with an
explicit message (`git commit -m ...`). After `git apply`, `--base` is required: no merge or
cherry-pick state records what was applied.

The PR's own edits are the diff <base>..<their-ref>, where <base> is, in this order: the
`--base` argument; the cherry-picked commit's parent when a cherry-pick is in progress; the
merge base of HEAD and <their-ref>. On a hotfix branch, pass
`--base $(git merge-base origin/<integration-branch> origin/<pr-branch>)`, or the diff would
also carry every integration-branch change to the file.

A file is left exactly as git left it (unstaged, conflict markers in place) and the exit status
is 1 when any of these holds: it is a lockfile (regenerate those with the package manager);
the PR deleted the file on one side; a hunk is not a one-for-one line replacement; or an old
line does not occur exactly once, as a whole line, both in the base version and on our side.
Line endings are kept as they are.
"""
from __future__ import annotations

import os
import subprocess
import sys

LOCKFILE_SUFFIXES = (
    "lock.yaml", ".lock", "lock.json", ".lockb", "go.sum", "gradle.lockfile", "lock.hcl",
)
ENV = dict(os.environ, GIT_LITERAL_PATHSPECS="1")


class Skip(Exception):
    pass


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args], env=ENV, stderr=subprocess.PIPE)


def strip_eol(line: bytes) -> bytes:
    return line.rstrip(b"\r\n")


def edits(base: str, theirs: str, path: str) -> list[tuple[bytes, bytes]]:
    """The PR's -old/+new pairs for one file, paired within each hunk."""
    diff = git("diff", "--no-color", "--no-ext-diff", "-U0", base, theirs, "--", path)
    pairs: list[tuple[bytes, bytes]] = []
    minus: list[bytes] = []
    plus: list[bytes] = []
    balanced = True
    for raw in diff.splitlines() + [b"@@"]:
        if raw.startswith(b"@@"):
            balanced = balanced and len(minus) == len(plus)
            pairs += list(zip(minus, plus))
            minus, plus = [], []
        elif raw.startswith(b"---") or raw.startswith(b"+++"):
            continue
        elif raw.startswith(b"-"):
            minus.append(strip_eol(raw[1:]))
        elif raw.startswith(b"+"):
            plus.append(strip_eol(raw[1:]))
    if not balanced or not pairs:
        raise Skip("not a one-for-one line replacement in every hunk")
    return pairs


def show(rev: str, path: str) -> bytes:
    try:
        return git("show", f"{rev}:{path}")
    except subprocess.CalledProcessError:
        raise Skip(f"no version of the file at {rev} (added or deleted on one side)")


def resolve(path: str, base: str, theirs: str) -> int:
    if path.endswith(LOCKFILE_SUFFIXES):
        raise Skip("lockfile, regenerate it with its package manager")
    pairs = edits(base, theirs, path)
    base_lines = [strip_eol(l) for l in show(base, path).splitlines(keepends=True)]
    ours = show("HEAD", path).splitlines(keepends=True)
    for old, new in pairs:
        if base_lines.count(old) != 1:
            raise Skip(f"line not exactly once in the base version: {old.decode(errors='replace').strip()}")
        hits = [i for i, l in enumerate(ours) if strip_eol(l) == old]
        if len(hits) != 1:
            raise Skip(f"line not exactly once on our side: {old.decode(errors='replace').strip()}")
        i = hits[0]
        ours[i] = new + ours[i][len(strip_eol(ours[i])):]
    with open(path, "wb") as fh:
        fh.write(b"".join(ours))
    git("add", "--", path)
    return len(pairs)


def main(argv: list[str]) -> int:
    args = argv[1:]
    base_arg = None
    if "--base" in args:
        i = args.index("--base")
        if i + 1 >= len(args):
            print("usage: reapply-pr-lines.py <their-ref> [--base <commit>]", file=sys.stderr)
            return 2
        base_arg = args[i + 1]
        del args[i : i + 2]
    if len(args) != 1:
        print("usage: reapply-pr-lines.py <their-ref> [--base <commit>]", file=sys.stderr)
        return 2
    theirs = args[0]
    git_dir = git("rev-parse", "--git-dir").decode().strip()
    if base_arg:
        base = base_arg
    elif os.path.exists(os.path.join(git_dir, "CHERRY_PICK_HEAD")):
        theirs = "CHERRY_PICK_HEAD"
        base = "CHERRY_PICK_HEAD^"
    else:
        base = git("merge-base", "HEAD", theirs).decode().strip()
    files = [f.decode() for f in git("diff", "--name-only", "-z", "--diff-filter=U").split(b"\0") if f]
    if not files:
        print("reapply-pr-lines: no conflicted files", file=sys.stderr)
        return 1
    failed = False
    for path in files:
        try:
            n = resolve(path, base, theirs)
            print(f"resolved {path}: {n} line(s) re-applied")
        except Skip as why:
            print(f"SKIP {path}: {why}", file=sys.stderr)
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
