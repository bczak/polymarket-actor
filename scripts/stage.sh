#!/usr/bin/env bash
# Collects everything one Actor needs into an empty folder: scripts/stage.sh <questions|clarifications|status> <folder>
set -euo pipefail
cd "$(dirname "$0")/.."
name="${1:?Actor name is missing}"
target="${2:?Target folder is missing}"

case "$name" in
    questions) source=. ;;
    clarifications | status) source="actors/$name" ;;
    *) echo "Unknown Actor: $name. Use questions, clarifications, or status." >&2; exit 1 ;;
esac

mkdir -p "$target"
if [ -n "$(ls -A "$target")" ]; then echo "$target is not empty" >&2; exit 1; fi
cp -R src package.json package-lock.json .dockerignore .gitignore "$target/"
cp -R "$source/.actor" "$source/README.md" "$target/"
