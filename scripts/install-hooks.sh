#!/bin/sh
# 在新设备（含 Ubuntu）启用业务数据防泄露 hooks
# 用法：在仓库根目录执行 sh scripts/install-hooks.sh
set -eu
ROOT=$(git rev-parse --show-toplevel)
cp "$ROOT/scripts/check-no-data.sh" "$ROOT/.git/hooks/pre-commit"
cp "$ROOT/scripts/check-no-data.sh" "$ROOT/.git/hooks/pre-push"
chmod +x "$ROOT/.git/hooks/pre-commit" "$ROOT/.git/hooks/pre-push"
echo "已安装 pre-commit 与 pre-push 业务数据防泄露钩子"
