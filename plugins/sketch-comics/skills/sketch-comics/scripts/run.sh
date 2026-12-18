#!/bin/bash
# Runs the sketch-comics CLI, installing the pinned npm packages first when needed.
# Usage: run.sh render|check|story|export|install-browser [args...]
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(dirname "$SCRIPT_DIR")"
LOCK="$SKILL_DIR/package-lock.json"
STAMP="$SKILL_DIR/node_modules/.installed-package-lock.json"

if ! command -v node >/dev/null 2>&1; then
    echo "error: Node.js 20 or newer is required (https://nodejs.org)" >&2
    exit 1
fi
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
    echo "error: Node.js 20 or newer is required (found $(node --version))" >&2
    exit 1
fi

# (Re)install whenever package-lock.json changes, so updates pick up new pinned versions.
# --ignore-scripts: none of the dependencies needs an install script.
if ! cmp -s "$LOCK" "$STAMP"; then
    echo "Installing pinned npm packages..." >&2
    (cd "$SKILL_DIR" && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error >&2)
    cp "$LOCK" "$STAMP"
    echo "Setup complete." >&2
fi

exec node "$SCRIPT_DIR/cli.mjs" "$@"
