#!/usr/bin/env bash
# 启动集成交付服务（FastAPI :8000），同时承载 /feedback/、/contracts/、/release/、/desk/ 与 /api/delivery。
set -euo pipefail
cd "$(dirname "$0")/../backend"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
fi
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "${PORT:-8000}"
