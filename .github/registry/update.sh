#!/usr/bin/env bash
# Refresh this repo's copy of the app registry from a clone of JoelMHarvey/fleet.
# Usage: .github/registry/update.sh <path to the fleet clone>
set -euo pipefail
FLEET="${1:?usage: .github/registry/update.sh <path to the fleet clone>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
cp "$FLEET/scripts/registry.py" "$HERE/fleet/scripts/registry.py"
cp "$FLEET/registry/apps.json" "$FLEET/registry/known-drift.json" "$HERE/fleet/registry/"
echo "Copied the registry from $FLEET. Commit .github/registry/fleet/."
