/* S1 背景計算（正式入口）：收到紀錄，算完整張卡再送回，附上要求的編號。Node 和瀏覽器共用。 */
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const answer = (A, d) => { const card = A.diagnose(d.recs, d.sel, d.now, d.opt); return { token: d.token, key: d.key, card, origin: A.origin(card) }; };
  if (node) {
    const { parentPort, workerData: d } = require('worker_threads');
    if (parentPort) parentPort.postMessage(answer(require('./adapter.js'), d));
  } else {
    self.importScripts('../tt.js', 'engine.js', 'bars.js', 'card.js', 'contract.js', 'sessions.js', 'events.js', 'reconcile.js', 'guard.js', 'adapter.js');
    self.onmessage = e => self.postMessage(answer(self.S1A, e.data));
  }
})();
