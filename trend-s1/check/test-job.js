/* 測試專用的背景工作：用假來源表計算，不是正式入口 */
'use strict';
const { parentPort, workerData: d } = require('worker_threads');
parentPort.postMessage(require(d.fake).diagnose(d.recs, d.sel, d.now, d.opt));
