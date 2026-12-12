#!/usr/bin/env python3
"""Resolve a conflicted merge of a dependency-bump branch by re-applying its own line edits.

    reapply-pr-lines.py <their-ref>

Run inside a repository that is mid-merge (`git merge --no-ff <their-ref>` stopped with
conflicts). For every conflicted file it takes OUR side, then applies each `-old` / `+new`
line pair that <their-ref> changed relative to the merge base. That is the exact edit a
version-bump PR made (a property, a tag, a pin), replayed on top of the other bumps already
merged into the sweep branch. Afterwards the file is staged; you finish with `git commit
--no-edit`.

It refuses (exit 1, nothing staged for that file) when the PR's diff is not a set of
one-for-one line replacements, or when an old line is missing or not unique on our side:
those conflicts need a human or a fresh regeneration (lockfiles are never resolved here;
regenerate them with the package manager instead).
"""
import subprocess
import sys


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], text=True)


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__.strip().splitlines()[2].strip(), file=sys.stderr)
        return 2
    theirs = sys.argv[1]
    files = git("diff", "--name-only", "--diff-filter=U").split()
    if not files:
        print("reapply-pr-lines: no conflicted files", file=sys.stderr)
        return 1
    base = git("merge-base", "HEAD", theirs).strip()
    failed = False
    for path in files:
        if path.endswith(("lock.yaml", ".lock", "lock.json", ".lockb", "go.sum", "gradle.lockfile", "lock.hcl")):
            print(f"SKIP {path}: lockfile, regenerate it with its package manager", file=sys.stderr)
            failed = True
            continue
        # Pair removed and added lines hunk by hunk: a deletion in one hunk must never be
        # "replaced" by an addition from another.
        diff = git("diff", "-U0", base, theirs, "--", path).splitlines()
        pairs: list[tuple[str, str]] = []
        minus: list[str] = []
        plus: list[str] = []
        balanced = True
        for line in diff + ["@@"]:
            if line.startswith("@@"):
                balanced = balanced and len(minus) == len(plus)
                pairs += list(zip(minus, plus))
                minus, plus = [], []
            elif line.startswith("-") and not line.startswith("---"):
                minus.append(line[1:])
            elif line.startswith("+") and not line.startswith("+++"):
                plus.append(line[1:])
        if not balanced or not pairs:
            print(f"SKIP {path}: not a one-for-one line replacement in every hunk", file=sys.stderr)
            failed = True
            continue
        ours = git("show", f"HEAD:{path}")
        for old, new in pairs:
            if ours.count(old + "\n") != 1:
                print(f"SKIP {path}: line not unique or missing on our side: {old.strip()}",
                      file=sys.stderr)
                failed = True
                break
            ours = ours.replace(old + "\n", new + "\n")
        else:
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(ours)
            subprocess.check_call(["git", "add", path])
            print(f"resolved {path}: {len(plus)} line(s) re-applied")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
