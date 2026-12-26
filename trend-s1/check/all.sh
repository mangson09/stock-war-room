#!/bin/sh
# 一次跑完全部檢查。執行環境直接拿掉對外網路（unshare -rn），拿不掉就停。
# 用法：all.sh [core|page] [quick]。core 不用瀏覽器；page 只跑開瀏覽器的部分；都不寫就兩組都跑。quick 略過改壞測試
# 兩組各有自己的乾淨對照，一組沒過不影響另一組的結果。每一項都印出退出碼，最後一行是總退出碼
cd "$(dirname "$0")/../.." || exit 1
unshare -rn true || { echo '不能禁網，停止'; exit 1; }
unshare -rn node -e "require('net').connect(443,'1.1.1.1').on('connect',()=>process.exit(1)).on('error',()=>process.exit(0))" || { echo '還連得到外面，停止'; exit 1; }
part=all; quick=
for a in "$@"; do case $a in core|page) part=$a ;; quick) quick=1 ;; *) echo "不認得 $a"; exit 1 ;; esac; done
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
bad=0; run() { unshare -rn node "$@"; c=$?; echo "　退出碼 $c　$*"; [ $c = 0 ] || bad=1; }
echo "node $(node -v)，開始 $(date -u +%FT%TZ)，已確認連不到外面"
sha256sum trend/engine.js trend/bars.js trend/card.js trend-s1/engine.js
if [ $part != page ]; then
  echo '── 核心組（不用瀏覽器）──'
  for d in trend trend-s1; do for q in '262 test' '33 review-30h' '25 review-30j' '29 review-30l' '45 review-30n' '45 review-30p' '41 review-30r'; do
    n=${q% *}; t=${q#* }; unshare -rn node $d/$t.js > "$tmp"; c=$?; s=$(tail -1 "$tmp"); case $s in "通過 $n 項，失敗 0 項"|"$n 項中，錯誤 0 項") ;; *) c="$c（結尾不是預期的 $n 項、零錯誤）"; bad=1 ;; esac; [ "$c" = 0 ] || bad=1; echo "$d/$t 退出碼 $c　$s"
  done; done
  # suite.js 會核對標題、項數、逐條數目和唯一的結尾摘要，不是只看退出碼
  for t in test-x test-z test-zb test-zd test-zf test-zh test-zj; do run trend-s1/check/suite.js $t.js; done
  for p in ZFS ZD5A ZD5B; do run trend-s1/check/suite.js test-min.js $p; done
  for t in 30z 30zb 30zd 30zf 30zh 30zj; do run trend-s1/check/repro-$t.js; done
  run trend-s1/check/suite.js test-s1.js --quick
  run --expose-gc trend-s1/check/suite.js test-s1.js
  [ "$quick" ] || run trend-s1/check/mutate.js core
fi
if [ $part != core ]; then
  echo '── 頁面組（要瀏覽器）──'
  run trend-s1/check/suite.js test-page.js
  [ "$quick" ] || run trend-s1/check/mutate.js page
fi
echo "結束 $(date -u +%FT%TZ)，總退出碼 $bad"
exit $bad
