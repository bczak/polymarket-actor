#!/usr/bin/env bash
# Deploys one or more Actors: scripts/deploy.sh questions clarifications status
set -euo pipefail
cd "$(dirname "$0")/.."
if [ $# -eq 0 ]; then echo "Usage: npm run deploy -- <questions|clarifications|status> [...]" >&2; exit 1; fi
if command -v apify >/dev/null; then apify=(apify); else apify=(npx --yes apify-cli@1.15.0); fi

for name in "$@"; do
    folder="$(mktemp -d)"
    scripts/stage.sh "$name" "$folder"
    echo "Deploying $name"
    (cd "$folder" && "${apify[@]}" push)
    rm -rf "$folder"
done
