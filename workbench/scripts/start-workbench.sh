#!/usr/bin/env bash
# 一键起绘本工作台（sidecar + 前端 dev）
#
#   ./scripts/start-workbench.sh             # 前台跑，Ctrl+C 一齐停
#   ./scripts/start-workbench.sh --detach    # 脱离当前终端后台跑（不被会话回收），日志在 /tmp/sb-workbench.log
#   ./scripts/start-workbench.sh --check     # 只查健康状态
#
# 环境变量（可选）：
#   SB_LLM_BASE_URL / SB_LLM_API_KEY / SB_LLM_MODEL          服务端默认写稿后端（key 不经过浏览器）
#   SB_IMAGE_BASE_URL / SB_IMAGE_API_KEY / SB_IMAGE_MODEL    出图后端（配合 adapters/）
#   SB_PORT（默认 5178）/ SB_WEB_PORT（默认 5173）
#
# 说明：脚本不保存任何 key，只用你已导出的环境变量；
#      在 MCode 沙箱里，secret 工具保存的 key 会自动注入到 bash 命令环境。
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
SELF="$HERE/$(basename "${BASH_SOURCE[0]}")"
SIDE_PORT="${SB_PORT:-5178}"
WEB_PORT="${SB_WEB_PORT:-5173}"
LOG="${TMPDIR:-/tmp}/sb-workbench.log"

if [ "${1:-}" = "--detach" ]; then
  shift
  cd "$ROOT"
  setsid nohup "$SELF" "$@" > "$LOG" 2>&1 < /dev/null &
  disown 2>/dev/null || true
  echo "已脱离启动（独立会话，不随终端/会话回收）。日志：$LOG"
  echo "查状态：$SELF --check"
  exit 0
fi

if [ "${1:-}" = "--check" ]; then
  echo "--- sidecar ---"
  curl -s -m 4 "http://127.0.0.1:${SIDE_PORT}/health" \
    | python3 -c "import json,sys; d=json.load(sys.stdin); print('ok=',d['ok'],'| mcp=',d['mcp']['ok'],d['mcp']['mode'],'| 写稿后端=',d.get('llm',{}).get('configured'),d.get('llm',{}).get('model'))" \
    || echo "sidecar 未运行"
  echo "--- 前端 ---"
  curl -s -o /dev/null -w "HTTP %{http_code}\n" -m 4 "http://127.0.0.1:${WEB_PORT}/" || echo "前端未运行"
  exit 0
fi

if [ -z "${SB_LLM_API_KEY:-}" ]; then
  echo "· 未设 SB_LLM_API_KEY：写稿通道会用「助手接单 / MCP 队列」，页面直写稿要自己填 key"
else
  echo "· 已检测到服务端写稿后端：${SB_LLM_MODEL:-未指定模型}"
fi

pids=()
cleanup() {
  for p in "${pids[@]:-}"; do kill "$p" 2>/dev/null || true; done
}
trap cleanup EXIT INT TERM

cd "$ROOT"
node sidecar/server.mjs > "${TMPDIR:-/tmp}/sb-sidecar.log" 2>&1 &
pids+=($!)
for i in $(seq 1 40); do
  curl -s -m 2 "http://127.0.0.1:${SIDE_PORT}/health" >/dev/null 2>&1 && break
  sleep 0.25
done

npx vite --host 127.0.0.1 --port "${WEB_PORT}" --strictPort > "${TMPDIR:-/tmp}/sb-vite.log" 2>&1 &
pids+=($!)

echo
echo "绘本工作台已启动："
echo "  前端    http://127.0.0.1:${WEB_PORT}"
echo "  sidecar http://127.0.0.1:${SIDE_PORT}"
echo "  日志    ${TMPDIR:-/tmp}/sb-sidecar.log  ${TMPDIR:-/tmp}/sb-vite.log"
echo "  停止    Ctrl+C（或 pkill -f 'sidecar/serv[e]r.mjs'）"
echo
wait
