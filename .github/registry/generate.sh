#!/usr/bin/env bash
# Write the home pages' app entries from the registry's copy.
#   index.html          the public front page: the apps in public.txt
#   me/index.html       the private area: every app
#   me/catalogue.json   every app, for the private area's show-or-hide switches
# Usage: .github/registry/generate.sh [--check]
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 .github/registry/home.py index.html --public "$@"
python3 .github/registry/home.py me/index.html "$@"
python3 .github/registry/home.py --catalogue me/catalogue.json "$@"
