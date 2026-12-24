// 48-1 四組（加「舊版 0 筆」一組）修前修後對照。ROOT=程式資料夾。全部假資料、假時間，不連網路
'use strict';
const path = require('path'), ROOT = process.env.ROOT, T = require(path.join(ROOT, 'swing/fake.js')), { D, at, mk, go, P } = T;
(async () => {
  const W = await T.load([], ROOT + '/worker.js'), call = T.caller(W), safe = T.caller(await T.load([], ROOT + '/worker-safe.js')), K = 'bk:' + D, clone = x => JSON.parse(JSON.stringify(x));
  const row = { code: '9999', name: '測試', b1: 94, b2: null, keep: null, stop: 90, stopBy: '1h' }, orders = { date: D, set: `${D}T00:55:00.000Z`, rows: [row] }, SW = { positions: [P()], closed: [], rev: 'r1' }, data = { positions: [P()], closed: [], orders };
  const tick = hm => go(E, at(hm), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(hm) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); let E;
  const F = { 內層壞列: await T.file({ ...data, positions: [P(), { id: 'b' }] }), 檢查碼錯: { ...await T.file(data), sum: '0'.repeat(64) }, 缺掛單表: await T.file({ ...data, orders: null }), 完整合格: await T.file(data), '舊名稱的0筆': await T.file({ positions: [], closed: [], orders: { ...orders, rows: [] } }) };
  const names = L => (L || []).map(x => x.key.replace(/(-\d{4}-).*/, '$1…')).join(' ') || '無', mark = r => (r.j.check ? r.j.check.state + '｜' : '') + (r.j.unverified || '沒有註明');
  for (const [name, old] of Object.entries(F)) {
    E = mk({ swing: SW, orders, beat: { at: at('13:58') }, [K]: clone(old), bkFail: { day: D, at: at('18:00'), why: { orders: 'none' } } }); const was = JSON.stringify(E.kv[K]);
    const l1 = (await call(E, '/backup/list', {}, at('18:00'))).j, a = await call(E, '/backup/export?key=' + K), b = await safe(E, '/backup/export?key=' + K), c = await call(E, '/backup/restore', { body: { backup: clone(old) } });
    await tick('18:01'); await tick('18:02'); const l2 = (await call(E, '/backup/list', {}, at('18:03'))).j, s2 = (await safe(E, '/backup/list', {}, at('18:03'))).j, L = T.bks(E), fresh = L.filter(k => k !== K);
    console.log(`【${name}】\n  下載正常版 HTTP ${a.status}：${mark(a)}\n  下載安全版 HTTP ${b.status}：${mark(b)}\n  比對 HTTP ${c.status}：${c.j.status || c.j.error}\n  18:00 清單：算成功=${names(l1.list)}；另列=${(l1.other || []).map(x => x.key + '（' + x.state + '）').join(' ') || '無'}；失敗訊息=${l1.fail ? '看得到' : '看不到'}`);
    console.log(`  18:01、18:02 之後：新增完整備份 ${fresh.length} 份${fresh.length ? `（持倉 ${E.kv[fresh[0]].data.positions.length}、掛單 ${E.kv[fresh[0]].data.orders.rows.length}，寫入 ${E.n[fresh[0]]} 次）` : ''}；舊檔${JSON.stringify(E.kv[K]) === was && !E.n[K] ? '一字不差、寫入 0 次' : '被改過'}\n  18:03 清單：算成功=${names(l2.list)}；失敗訊息=${l2.fail ? '看得到' : '看不到'}；安全版算成功=${names(s2.list)}\n  真通知 ${E.sent.length} 則`);
  }
})();
