#!/usr/bin/env bash
# 本机按需试玩入口（仅回环 127.0.0.1:3000，无云凭据模式）
# 用法：bash docs/demo/playtest.sh   （前台运行，Ctrl-C 正常退出）
set -euo pipefail
cd "$(dirname "$0")/../.."
if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "3000 已被占用，不重复启动（不覆盖别的进程）"
  echo "占用者："; lsof -nP -iTCP:3000 -sTCP:LISTEN | tail -1
  exit 1
fi
echo "启动中（127.0.0.1:3000）……就绪后浏览器打开 http://127.0.0.1:3000/"
exec npm run dev -- -H 127.0.0.1 -p 3000
