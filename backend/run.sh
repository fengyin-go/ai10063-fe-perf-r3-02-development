#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  python3 -m venv .venv
fi
# 常规 venv 带 pip；部分精简环境的 .venv 只有解释器与已装依赖，
# 此时跳过安装（依赖已在环境中），避免 .venv/bin/pip 不存在导致启动失败。
if [ -x .venv/bin/pip ]; then
  .venv/bin/pip install -q -r requirements.txt
elif .venv/bin/python -m pip --version >/dev/null 2>&1; then
  .venv/bin/python -m pip install -q -r requirements.txt
else
  echo "run.sh: .venv 中没有 pip，跳过依赖安装（假定 requirements 已就绪）" >&2
fi
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
