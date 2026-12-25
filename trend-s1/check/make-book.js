/* 重新產生示範頁的帳（book.js）。用法：node trend-s1/check/make-book.js > trend-s1/book.js。情境或假資料改了才需要重跑 */
'use strict';
const path = require('path'), dir = process.env.S1DIR ? path.resolve(process.env.S1DIR) : path.join(__dirname, '..');
const book = () => { const D = require(path.join(dir, 'scenes.js')); return Object.fromEntries(D.SCENES.map(s => [s.id, D.build(s).marks])); };
const text = b => `/* 示範頁發布端的帳：每個情境的截止時間、紀錄指紋、警戒指紋、存檔狀態。全部是自編資料。由 check/make-book.js 產生，不要手改 */\n(function (root) {\n  'use strict';\n  const BOOK = {\n${Object.entries(b).map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`).join('\n')}\n  };\n  if (typeof module !== 'undefined' && module.exports) module.exports = BOOK; else root.S1BOOK = BOOK;\n})(typeof window !== 'undefined' ? window : globalThis);\n`;
module.exports = { book, text };
if (require.main === module) process.stdout.write(text(book()));
