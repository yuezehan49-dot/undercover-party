#!/usr/bin/env bash
# bash tests/restart-recording.sh [--port 3010]
# Reuse the isolated build and process supervisor. Skip the refresh rehearsal.
set -euo pipefail
exec bash "$(dirname "$0")/demo-recording.sh" --restart "$@"
