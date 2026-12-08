#!/usr/bin/env bash
# 无 root 的 Debian/Ubuntu 环境准备 Chromium 运行库：
# 用 apt-get download 拉取依赖 deb，解压到用户目录；验证运行时由
# verification/lib/browser.mjs 自动把该目录加入 LD_LIBRARY_PATH。
# 有 root 的常规环境可直接：sudo npx playwright install --with-deps chromium
set -euo pipefail
LIBS_ROOT="${HOME}/chrome-libs/root"
DEBS_DIR="${HOME}/chrome-libs/debs"
LIST_DIR="/tmp/apt-lists-delivery"
mkdir -p "$DEBS_DIR" "$LIST_DIR/partial" "$LIBS_ROOT"

if [ ! -f "$LIST_DIR/lists.done" ]; then
  apt-get -o Dir::State::Lists="$LIST_DIR" \
          -o Dir::Cache=/tmp/apt-cache-delivery \
          -o Dir::Cache::Archives=/tmp/apt-cache-delivery/archives \
          -o Debug::NoLocking=true update
  touch "$LIST_DIR/lists.done"
fi

cd "$DEBS_DIR"
apt-get -o Dir::State::Lists="$LIST_DIR" \
        -o Dir::Cache=/tmp/apt-cache-delivery \
        -o Dir::Cache::Archives=/tmp/apt-cache-delivery/archives \
        -o Debug::NoLocking=true download \
  libnss3 libnspr4 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libatspi2.0-0 \
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libxkbcommon0 \
  libasound2 libcups2 libdrm2 libxi6 libavahi-client3 libavahi-common3 \
  libwayland-server0 fonts-wqy-zenhei

for d in ./*.deb; do dpkg-deb -x "$d" "$LIBS_ROOT"; done
mkdir -p "${HOME}/.local/share/fonts"
find "$LIBS_ROOT" \( -name '*.ttc' -o -name '*.ttf' \) -exec cp -n {} "${HOME}/.local/share/fonts/" \; 2>/dev/null || true
echo "Chrome libs extracted to $LIBS_ROOT"
