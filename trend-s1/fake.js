/*
 * S1 自編資料：把假行情改寫成「只增不改的紀錄」，走轉接層。全部是編的，沒有任何真實股票或來源回應。
 * 「假供應商承諾」只存在這個檔案，用來測試有證明時會怎樣；真實的契約表是空的。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, K = node ? require('./bars.js') : root.TBARS, Q = node ? require('./contract.js') : root.S1C, S1A = node ? require('./adapter.js') : root.S1A;
  const iso = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 19) + '+08:00', H = 3600000, SYM = 'FAKE1', SEG = 'TWSE:FAKE1:1';
  // 假來源表的兩筆。type 只是給測試工具辨認用，不會混進行情紀錄
  const CONTRACT = { type: 'contract', kind: 'supplier', id: 'fake-contract', version: '1', known: 0, publisher: '假供應商', dataset: 'fake-min', endpoint: 'candles', scope: 'regular', tfs: ['h1', 'm15'], omitMeansNone: ['stock'], unit: 'iso', format: '1', doc: 'fake-doc', basis: '原始價、一般交易、含收盤撮合', commitment: '自編承諾，只供測試', approvedBy: 'Manson', numbered: true };
  const OFFICIAL = { type: 'contract', kind: 'official', id: 'fake-official', version: '1', known: 0, publisher: '假交易所', dataset: 'fake-day', endpoint: 'close', scope: 'regular', tfs: ['d1'], omitMeansNone: ['stock'], unit: 'iso', format: '1', doc: 'fake-doc', basis: '原始價、一般交易、含收盤撮合', commitment: '自編官方資料，只供測試', approvedBy: 'Manson', numbered: true };
  /*
   * 假權威：代替「供應商簽章」和「內部流程蓋章」。只有這個檔案算得出來，轉接層只能拿去問對不對。
   * 內部流程能發商品、日曆、場次、公告、核對、對帳、撤回；收件端只負責蓋收件章（內容、編號、收到時間）；永久缺和補件核對只有代表 Manson 的那一個能發
   */
  const SEAL = (who, text) => Q.sha256(`假權威|${who}|${text}`), verify = who => (text, seal) => seal === SEAL(who, text);
  const ISSUER = { kind: 'issuer', version: '1', markets: ['TWSE', 'TPEX'], symbols: null, from: 0, until: null };
  const ISSUERS = [{ ...ISSUER, id: 'fake-desk', types: Q.FACTS, approvedBy: 'Manson', verify: verify('fake-desk') }, { ...ISSUER, id: 'fake-intake', types: Q.INTAKE, approvedBy: 'Manson', verify: verify('fake-intake') }, { ...ISSUER, id: 'fake-manson', types: Q.HUMAN, person: 'Manson', approvedBy: 'Manson', verify: verify('fake-manson') }];
  const plain = l => l.map(({ type, ...c }) => ({ ...c, verify: verify(c.publisher) })).concat(ISSUERS), split = recs => [recs.filter(r => r.type === 'contract'), recs.filter(r => r.type !== 'contract')];
  // 測試專用入口：把假來源表抽出來交給 forTest，其餘是行情紀錄
  const call = name => (recs, ...rest) => { const [c, data] = split(recs); return S1A.forTest(plain(c))[name](data, ...rest); };
  const T = { assemble: call('assemble'), diagnose: call('diagnose'), examine: call('examine'), reconcile: (...a) => sign(call('reconcile')(...a)) };
  const at = (day, h) => Date.parse(`${day}T${h.length === 5 ? h + ':00' : h}+08:00`);

  // 終值證明。to 沒給就用收到的時間
  function proof(tf, day, known, o) {
    o = o || {};
    const off = tf === 'd1';
    return { kind: off ? 'official' : 'supplier', publisher: off ? '假交易所' : '假供應商', dataset: off ? 'fake-day' : 'fake-min', endpoint: off ? 'close' : 'candles', symbol: SYM, day, from: K.dayMs(day) + 9 * H, to: known, scope: 'regular', session: Q.sessionOf('TWSE', day), closing: o.session || `S-${day}`, version: '1', revision: 'numbered', doc: 'fake-doc', evidence: 'fake', market: 'TWSE', contract: off ? OFFICIAL.id : CONTRACT.id, contractVersion: '1', ...(off ? { status: 'published' } : {}), ...o.proof };
  }
  // 證明綁定內容：算出這份回應的指紋放進證明
  // 中介紀錄則由對應的發出者蓋章
  function sign(r) {
    if (Q.FACTS.includes(r.type) || Q.HUMAN.includes(r.type)) { const issuer = Q.HUMAN.includes(r.type) && r.by === 'Manson' ? 'fake-manson' : 'fake-desk', x = { ...r, stamp: { issuer, version: '1' } }; return { ...x, stamp: { ...x.stamp, seal: SEAL(issuer, Q.stampText(x)) } }; }
    if (!Q.INTAKE.includes(r.type)) return r;
    const hash = Q.contentHash(r), p = r.proof && { ...r.proof, ...(r.type === 'proof' ? {} : { hash }) }, x = { ...r, ...(p ? { proof: { ...p, seal: SEAL(p.publisher, Q.sealText(p)) } } : {}), stamp: { issuer: 'fake-intake', version: '1' } };
    return { ...x, stamp: { ...x.stamp, seal: SEAL('fake-intake', Q.intakeText(x, hash)) } };
  }
  let seq = 0; const reset = () => { seq = 0; };      // 示範頁每個情境從頭編號，算幾次都是同一份紀錄
  function bars(tf, day, rows, known, o) {
    o = o || {};
    const off = tf === 'd1', r = { type: 'bars', id: o.id || `B${++seq}`, known, market: 'TWSE', symbol: SYM, tf, day, dataset: off ? 'fake-day' : 'fake-min', endpoint: off ? 'close' : 'candles', adjusted: false, unit: 'iso', rows };
    if (o.proof !== null) r.proof = proof(tf, day, known, o);
    ['rev', 'gone', 'from', 'to', 'adjusted', 'unit', 'dataset', 'src', 'snapshot'].forEach(k => { if (o[k] !== undefined) r[k] = o[k]; });
    return sign(r);
  }
  const row = (tf, day, start, b) => ({ t: tf === 'd1' ? day : iso(start), h: b.h, l: b.l, c: b.c });
  const session = (day, o) => { o = o || {}; const id = o.id || `S-${day}`; return sign({ type: 'session', id: 'R-' + id, v: id, chain: `C-${o.symbol || 'all'}-${day}`, known: o.known || at(day, o.close || '13:30'), market: 'TWSE', ...(o.symbol ? { symbol: o.symbol, day } : { from: day, to: day, complete: true }), state: o.state || 'closed', ...(o.state === 'delayed' ? {} : { close: o.close || '13:30' }), ...(o.supersedes ? { supersedes: o.supersedes } : {}) }); };
  const calendar = (day, state, o) => { o = o || {}; const v = o.v || `K-${day}`; return sign({ type: 'calendar', id: 'R-' + v, v, known: o.known == null ? at(day, '08:00') : o.known, market: 'TWSE', day, state, confirmed: o.confirmed !== false, ...(o.supersedes ? { supersedes: o.supersedes } : {}) }); };
  const check = (what, kind, from, to, known, o) => sign({ type: 'check', id: `X-${what}-${kind}-${from}-${to}-${known}`, what, kind, market: 'TWSE', from, to, known, ok: true, pages: 1, got: 1, ...o });
  const checks = (from, to, known) => [check('calendar', 'calendar', from, to, known), ...['dividend', 'reduction', 'split'].map(k => check('events', k, from, to, known))];
  const event = (id, v, day, prev, ref, known, o) => sign({ type: 'event', id: `E-${id}-${v}`, event: id, v, known, market: 'TWSE', symbol: SYM, what: 'dividend', status: 'official', day, prev: String(prev), ref: String(ref), raw: true, ...o });
  // 撤回：另存一筆，用內容指紋指名。原紀錄一個字都不動
  const withdraw = (r, known, o) => sign({ type: 'withdraw', id: `W-${r.id}-${known}`, known, market: r.market, symbol: r.symbol, day: r.day, target: Q.contentHash(r), ...o });
  // 一次重抓的收據：永久缺要靠至少三筆這種紀錄，不是人工一句話
  const receipt = (tf, day, start, end, known, o) => sign({ type: 'try', id: `TRY-${tf}-${start}-${known}`, known, market: 'TWSE', symbol: SYM, tf, day, from: start, to: end, kind: 'empty', healthy: true, reply: Q.sha256(`假回應|${tf}|${start}|${known}`), ...o });
  const symbol = (start, o) => sign({ type: 'symbol', id: 'SEG', v: 'SEG', known: 0, seg: SEG, market: 'TWSE', code: SYM, cls: 'stock', from: '2020-01-01', start, ...o });

  // 把 demo.js 或 cases.js 的輸入改寫成紀錄。o.contract === false：沒有供應商承諾
  function fromInput(inp, o) {
    o = o || {};
    const out = [], tfs = ['d1', 'h1', 'm15'].filter(tf => inp[tf]), days = inp.d1.days, first = {}, last = days[days.length - 1];
    ['d1', 'h1', 'm15'].forEach(tf => { first[tf] = inp[tf] ? inp[tf].days[0] : last; });
    if (first.h1 < first.d1) first.d1 = first.h1;
    const all = [...new Set(tfs.flatMap(tf => inp[tf].days))].sort();
    out.push(symbol(first, o.symbol), ...checks(all[0], last, 0), OFFICIAL);
    if (o.contract !== false) out.push(CONTRACT);
    all.forEach(d => { out.push(calendar(d, 'open', { known: at(d, '08:00') })); if (!(o.noClose && o.noClose.includes(d))) out.push(session(d)); });
    tfs.forEach(tf => inp[tf].bars.forEach((b, k) => { const day = K.ymdOf(k); out.push(bars(tf, day, [row(tf, day, k, b)], b.arr)); }));
    tfs.forEach(tf => Object.entries(inp[tf].noTrade || {}).forEach(([k, t]) => out.push(sign({ type: 'noTrade', id: `N-${tf}-${k}`, market: 'TWSE', symbol: SYM, tf, day: K.ymdOf(+k), start: +k, known: t, dataset: tf === 'd1' ? 'fake-day' : 'fake-min', endpoint: tf === 'd1' ? 'close' : 'candles', ...(o.contract === false && tf !== 'd1' ? {} : { proof: proof(tf, K.ymdOf(+k), t) }) }))));
    Object.entries(inp.d1.events || {}).forEach(([d, e]) => { if (e.prev) out.push(event('EV-' + d, 'v1', d, e.prev, e.ref, e.known)); });
    return out.sort((a, b) => a.known - b.known);
  }
  const api = { ...T, reset, plain, split, sign, ISSUERS, OFFICIAL, SYM, SEG, CONTRACT, sel: { seg: SEG }, iso, at, proof, bars, row, session, calendar, check, checks, event, symbol, withdraw, receipt, fromInput };
  if (node) module.exports = api; else root.S1F = api;
})(typeof window !== 'undefined' ? window : globalThis);
