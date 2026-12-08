#!/usr/bin/env bash
# 样式渠道独立发布 / 回滚 / 兼容检查 CLI（发布席的命令行操作面）。
# 用法：
#   scripts/style-release.sh channels
#   scripts/style-release.sh compat contract 1.0.0 2.0.0
#   scripts/style-release.sh publish feedback 1.1.0
#   scripts/style-release.sh publish contract 2.0.0 --confirm-layout
#   scripts/style-release.sh rollback contract            # 回滚到上一版本
#   scripts/style-release.sh rollback contract 1.0.0       # 回滚到指定版本
# 服务地址可用 BASE_URL 覆盖，默认 http://127.0.0.1:8000
set -euo pipefail
BASE_URL="${BASE_URL:-http://127.0.0.1:8000}"
API="$BASE_URL/api/delivery"
cmd="${1:-}"; shift || true

case "$cmd" in
  channels)
    curl -fsS "$API/channels" | python3 -m json.tool
    ;;
  compat)
    channel="${1:?channel}"; from="${2:?from}"; to="${3:?to}"
    curl -fsS "$API/compat/check?channel=$channel&from=$from&to=$to" | python3 -m json.tool
    ;;
  publish)
    channel="${1:?channel}"; version="${2:?version}"; shift 2 || true
    confirm="false"
    for arg in "$@"; do [ "$arg" = "--confirm-layout" ] && confirm="true"; done
    curl -fsS -X POST "$API/channels/$channel/publish" \
      -H 'Content-Type: application/json' \
      -d "{\"version\":\"$version\",\"confirmLayoutChange\":$confirm,\"actor\":\"release-seat-cli\"}" \
      | python3 -m json.tool
    ;;
  rollback)
    channel="${1:?channel}"; version="${2:-}"
    if [ -n "$version" ]; then
      body="{\"version\":\"$version\",\"actor\":\"release-seat-cli\"}"
    else
      body="{\"actor\":\"release-seat-cli\"}"
    fi
    curl -fsS -X POST "$API/channels/$channel/rollback" \
      -H 'Content-Type: application/json' -d "$body" | python3 -m json.tool
    ;;
  reset)
    curl -fsS -X POST "$API/drill/reset" | python3 -m json.tool
    ;;
  *)
    cat <<'USAGE'
用法: style-release.sh {channels|compat <ch> <from> <to>|publish <ch> <ver> [--confirm-layout]|rollback <ch> [ver]|reset}
USAGE
    exit 1
    ;;
esac
