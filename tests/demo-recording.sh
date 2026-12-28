#!/usr/bin/env bash
# bash tests/demo-recording.sh [--port 3000] [--check]
# Default: stay in the foreground until Ctrl-C. --check: rehearse and release.
set -euo pipefail
cd "$(dirname "$0")/.."

# Start with a clean environment even if the caller uses a cloud configuration.
exec env -i PATH="$PATH" LANG="${LANG:-en_US.UTF-8}" node tests/demo-recording.mjs "$@"
