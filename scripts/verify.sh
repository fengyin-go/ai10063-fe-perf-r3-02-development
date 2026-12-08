#!/usr/bin/env bash
# 一键运行完整真实视口验证（自动启动后端 :8011 与 Chromium）。
set -euo pipefail
cd "$(dirname "$0")/../verification"

# 本机无 root 时，Chromium 依赖库解压在 /home/node/chrome-libs/root（由
# verification/setup-chrome-libs.sh 准备）；Playwright 启动辅助会自动注入。
if [ ! -d node_modules/playwright ]; then
  npm install
  npx playwright install chromium
fi

exec node run.mjs "$@"
