#!/bin/sh
# 业务数据防泄露闸门：commit 检查暂存区，push 检查待推送的全部提交
# 用法：
#   scripts/check-no-data.sh              # pre-commit：检查暂存区
#   scripts/check-no-data.sh --pre-push   # pre-push：读取 stdin 的 ref 列表检查待推提交
set -eu

SENSITIVE='(^|/)(data/|\.env($|\.)|auth\.json$|backup-.*\.json$|.*-backup.*\.json$)|\.(db|db-shm|db-wal|db-journal|sqlite|sqlite-wal|sqlite-shm|sqlite3|enc|log|pem|key)$'

check_files() {
  bad=$(printf '%s\n' "$1" | grep -E "$SENSITIVE" || true)
  if [ -n "$bad" ]; then
    echo "阻止操作：检测到业务数据或敏感文件，禁止提交/推送到远程仓库：" >&2
    echo "$bad" >&2
    echo "处理办法：git restore --staged <文件> 或 git rm --cached <文件>，并确认 .gitignore 已排除。" >&2
    exit 1
  fi
}

if [ "${1:-}" = "--pre-push" ]; then
  while read -r local_ref local_sha remote_ref remote_sha; do
    [ -n "$local_ref" ] || continue
    if [ "$local_sha" = "0000000000000000000000000000000000000000" ]; then
      continue
    fi
    if [ "$remote_sha" = "0000000000000000000000000000000000000000" ]; then
      files=$(git ls-tree -r --name-only "$local_sha")
    else
      files=$(git diff --name-only "$remote_sha" "$local_sha")
    fi
    if [ -n "$files" ]; then
      check_files "$files"
    fi
  done
  echo "PASS: 待推送提交中无业务数据"
else
  files=$(git diff --cached --name-only --diff-filter=ACMR)
  if [ -n "$files" ]; then
    check_files "$files"
  fi
  echo "PASS: 暂存区中无业务数据"
fi
