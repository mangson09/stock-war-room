/* 示範頁的背景計算：只算自編情境（假來源表），算完整張才送回，附上要求的編號。 */
'use strict';
self.window = self;
self.importScripts('../tt.js', 'engine.js', 'bars.js', 'card.js', 'contract.js', 'sessions.js', 'events.js', 'reconcile.js', 'guard.js', 'adapter.js', 'alerts.js', 'evidence.js', 'fake.js', 'demo.js', 'cases.js', 'book.js', 'scenes.js');
self.onmessage = e => {
  const { token, key, feed } = e.data, r = self.S1D.build(self.S1D.SCENES.find(s => s.id === key));
  self.postMessage({ token, key, ...r, versions: self.S1D.versions(key, feed, r.marks), origin: self.S1A.origin(r.card) });
};
