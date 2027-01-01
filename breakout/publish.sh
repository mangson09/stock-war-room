#!/usr/bin/env bash
# 把最新紀錄複製到 main 的 breakout/latest.json（給網頁讀）。用法：bash breakout/publish.sh 紀錄檔
# 作法跟 picks/publish.sh 一樣：內容沒變就不動；main 剛好有別的更新時，重新拿最新版再試，不會蓋掉別人的東西
set -euo pipefail
src=$(realpath "$1"); mark=${MARK:-/tmp/published}; rm -f "$mark"
same() { node -e "const f=require('fs'),d=p=>{const j=JSON.parse(f.readFileSync(p));return JSON.stringify([j.days,j.orders,j.pending])};process.exit(d(process.argv[1])===d(process.argv[2])?0:1)" "$1" "$2" 2>/dev/null; }
for i in 1 2 3 4; do
  git fetch -q --depth=1 origin main
  git worktree remove --force /tmp/site 2>/dev/null || true
  git worktree add -q --detach /tmp/site FETCH_HEAD
  if same "$src" /tmp/site/breakout/latest.json; then echo "沒有變，不用更新網站"; exit 0; fi
  cp "$src" /tmp/site/breakout/latest.json
  git -C /tmp/site add breakout/latest.json
  git -C /tmp/site -c user.name='github-actions[bot]' -c user.email='41898741+github-actions[bot]@users.noreply.github.com' commit -q -m "突破拉回單：更新網站上的紀錄"
  if git -C /tmp/site push -q origin HEAD:main; then echo "已更新網站上的紀錄"; touch "$mark"; exit 0; fi
  sleep $((i * 3))
done
echo "推不上去，網站先用舊的紀錄" >&2; exit 1
