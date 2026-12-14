#!/bin/sh
# 仓库门禁统一入口。判据见 AGENTS.md §五。
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
NODE=${NODE:-$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node}
CHECK=${CHECK:-$HOME/.dsh/skills/project-self-check/scripts/check.mjs}

[ -x "$NODE" ] || { echo "缺少 Node：$NODE" >&2; exit 2; }
[ -f "$CHECK" ] || { echo "缺少 project-self-check：$CHECK（无法验证，不算通过）" >&2; exit 2; }

cd "$ROOT"

ensure_hooks() {
  git rev-parse --git-dir >/dev/null 2>&1 || return 0
  if [ "$(git config --get core.hooksPath 2>/dev/null || true)" != "hooks" ]; then
    git config core.hooksPath hooks
    echo "已自动启用 hooks/（core.hooksPath=hooks）" >&2
  fi
}

ensure_hooks

case "${1:-}" in
  --install)
    echo "已启用 hooks/（commit-msg）"
    ;;
  --build)
    exec "$NODE" "$CHECK" --audit --build --strict
    ;;
  --full)
    for d in plugins/*/; do
      (cd "$d" && "$NODE" build.mjs && "$NODE" --check client.js && "$NODE" --test 'test/*.test.mjs') \
        || { echo "门禁失败：$d" >&2; exit 1; }
    done
    "$NODE" "$CHECK" --full --strict || exit $?
    exec "$NODE" "$CHECK" --audit --strict
    ;;
  *)
    exec "$NODE" "$CHECK" --audit --strict
    ;;
esac
