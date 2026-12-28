/*
 * 給 old.js 用：原測試 test.js 有 40 項自己不印（ok.quiet），要逐條看就得把它們印出來。凍結的檔案不改，只在載入的那一刻、在記憶體裡拿掉「if (!ok.quiet) 」這一處
 * 用法：ECHO=test.js 的完整路徑 node --require trend-s1/check/echo.js 那支 test.js。那一處不是剛好一個就停，不猜
 */
'use strict';
const fs = require('fs'), path = require('path'), M = require('module'), js = M._extensions['.js'], file = process.env.ECHO && path.resolve(process.env.ECHO), CUT = 'if (!ok.quiet) ';
if (file) M._extensions['.js'] = (m, f) => { if (path.resolve(f) !== file) return js(m, f); const l = fs.readFileSync(f, 'utf8').split(CUT); if (l.length !== 2) throw new Error(`${f} 裡「${CUT.trim()}」有 ${l.length - 1} 處，應該剛好一處`); m._compile(l.join(''), f); };
