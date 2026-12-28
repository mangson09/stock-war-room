#!/usr/bin/env bash
# 把最新紀錄複製到 main 的 picks/latest.json（給網頁讀）。用法：bash picks/publish.sh 紀錄檔
# 名單和追蹤沒有變就不動；main 剛好有別的更新時，重新拿最新版再試，不會蓋掉別人的東西
set -euo pipefail
src=$(realpath "$1"); mark=${MARK:-/tmp/published}; rm -f "$mark"
same() { node -e "const f=require('fs'),d=p=>JSON.stringify(JSON.parse(f.readFileSync(p)).days);process.exit(d(process.argv[1])===d(process.argv[2])?0:1)" "$1" "$2" 2>/dev/null; }
for i in 1 2 3; do
  git fetch -q --depth=1 origin main
  git worktree remove --force /tmp/site 2>/dev/null || true
  git worktree add -q --detach /tmp/site FETCH_HEAD
  if same "$src" /tmp/site/picks/latest.json; then echo "名單和追蹤沒有變，不用更新網站"; exit 0; fi
  cp "$src" /tmp/site/picks/latest.json
  git -C /tmp/site add picks/latest.json
  git -C /tmp/site -c user.name='github-actions[bot]' -c user.email='41898741+github-actions[bot]@users.noreply.github.com' commit -q -m "每日前三名：更新網站上的名單"
  if git -C /tmp/site push -q origin HEAD:main; then echo "已更新網站上的名單"; touch "$mark"; exit 0; fi
  sleep $((i * 3))
done
echo "三次都推不上去，網站先用舊的名單" >&2; exit 1
