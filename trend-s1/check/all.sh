#!/bin/sh
# 一次跑完全部檢查。執行環境直接拿掉對外網路（unshare -rn），拿不掉就停。
cd "$(dirname "$0")/../.." || exit 1
unshare -rn true || { echo '不能禁網，停止'; exit 1; }
N='unshare -rn node'; bad=0
sha256sum trend/engine.js trend/bars.js trend/card.js trend-s1/engine.js
for d in trend trend-s1; do for t in test review-30h review-30j review-30l review-30n review-30p review-30r; do printf '%s/%s ' $d $t; $N $d/$t.js > /tmp/s1.out || bad=1; tail -1 /tmp/s1.out; done; done
$N trend-s1/check/test-x.js || bad=1
$N trend-s1/check/test-z.js || bad=1
$N trend-s1/check/test-zb.js || bad=1
$N trend-s1/check/test-page.js || bad=1
$N trend-s1/check/repro-30z.js || bad=1
$N trend-s1/check/repro-30zb.js || bad=1
$N --expose-gc trend-s1/check/test-s1.js || bad=1
[ "$1" = quick ] || $N trend-s1/check/mutate.js || bad=1
exit $bad
