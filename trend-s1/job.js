/* S1 背景計算：收到紀錄，算完整張卡再送回。Node 和瀏覽器共用。 */
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  if (node) {
    const { parentPort, workerData: d } = require('worker_threads');
    if (parentPort) parentPort.postMessage(require('./adapter.js').diagnose(d.recs, d.sel, d.now, d.opt));
  } else {
    self.importScripts('../tt.js', 'engine.js', 'bars.js', 'card.js', 'contract.js', 'sessions.js', 'events.js', 'reconcile.js', 'guard.js', 'adapter.js');
    self.onmessage = e => self.postMessage(self.S1A.diagnose(e.data.recs, e.data.sel, e.data.now, e.data.opt));
  }
})();
