/*
 * 跑一支測試，照 gauge.js 的名單核對它是不是完整跑完（標題、項數、逐條數目、唯一的結尾摘要、退出碼）。all.sh 用。
 * 用法：unshare -rn node trend-s1/check/suite.js 測試檔 [參數]。逐條通過的不印，只印錯誤、中斷和摘要。退出碼：0 完整而且乾淨，1 不是
 */
'use strict';
const path = require('path'), { spawnSync } = require('child_process'), G = require('./gauge.js'), [file, ...args] = process.argv.slice(2), label = [file, ...args].join(' ');
const r = spawnSync(process.execPath, [...process.execArgv, path.join(__dirname, String(file)), ...args, '--all'], { encoding: 'utf8', maxBuffer: 1e9 }), t = G.read(label, { out: r.stdout + r.stderr, c: r.status, signal: r.signal, fault: r.error && r.error.message }), bad = G.unclean(t);
let hide = false;   // 通過的那一項連同它後面接的幾行都不印
console.log((r.stdout + r.stderr).split('\n').filter(x => { if (/^✓　/.test(x)) hide = true; else if (/^(✗|！|測具中斷|快速組|完整組|量測)|：\d+ 項，錯誤 \d+ 項/.test(x)) hide = false; return x.trim() && !hide; }).join('\n')); console.log(bad.length ? `✗ 不完整或沒過　${label}：${bad.join('；')}` : `完整　${label}：逐條 ${t.n} 項都對得上`); process.exitCode = bad.length ? 1 : 0;
