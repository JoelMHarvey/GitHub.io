#!/usr/bin/env bash
# Write the home page's app entries from the registry's copy.
# Usage: .github/registry/generate.sh [--check]
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 .github/registry/home.py index.html "$@"
