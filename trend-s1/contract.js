/*
 * S1 轉接層 1：版本鏈、來源契約、終值證明、數字與時間格式（30w 第四、五節）
 * ------------------------------------------------------------
 * 純函式，不連網。原則：沒有證明就不填「涵蓋到幾點」，讓那一根維持待核。
 */
(function (root) {
  'use strict';
  const num = Number.isFinite;
  // 正式核准的來源表。空的：S1 沒有任何來源可以證明終值。只能改程式、經 Manson 核准才會增加，資料裡自己帶來的契約一律不收
  const REGISTRY = Object.freeze([]);
  // 規則和程式的版本。畫面和背景各自載入一份，兩邊不同（例如其中一邊拿到舊的快取）就不採用結果
  const RULES = 's1-v1.0-30zf';

  // SHA-256（瀏覽器和 Node 共用，不靠外部套件）
  const RK = [], H0 = []; for (let n = 2; RK.length < 64; n++) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { const f = x => ((x - Math.floor(x)) * 4294967296) | 0; if (H0.length < 8) H0.push(f(Math.sqrt(n))); RK.push(f(Math.cbrt(n))); } }
  const ENC = new TextEncoder();
  // 展開、暫存區和短訊息的緩衝區重複使用，不必每次重新配置。同步執行、不會重入
  const RKI = Int32Array.from(RK), X = new Int32Array(64), W0 = new Int32Array(16 * 64);
  function sha256(text) {
    const b = ENC.encode(text), len = b.length, n = ((len + 8) >> 6) + 1, w = n <= 64 ? W0.fill(0, 0, n * 16) : new Int32Array(n * 16);
    for (let i = 0; i < len; i++) w[i >> 2] |= b[i] << (24 - (i & 3) * 8);
    w[len >> 2] |= 0x80 << (24 - (len & 3) * 8); w[n * 16 - 1] = len * 8; w[n * 16 - 2] = Math.floor(len / 536870912);
    let h0 = H0[0], h1 = H0[1], h2 = H0[2], h3 = H0[3], h4 = H0[4], h5 = H0[5], h6 = H0[6], h7 = H0[7];
    for (let o = 0; o < n; o++) {
      for (let i = 0; i < 16; i++) X[i] = w[o * 16 + i];
      for (let i = 16; i < 64; i++) { const p = X[i - 15], q = X[i - 2]; X[i] = (X[i - 16] + (((p >>> 7) | (p << 25)) ^ ((p >>> 18) | (p << 14)) ^ (p >>> 3)) + X[i - 7] + (((q >>> 17) | (q << 15)) ^ ((q >>> 19) | (q << 13)) ^ (q >>> 10))) | 0; }
      let a = h0, c = h1, d = h2, e = h3, f = h4, g = h5, k = h6, l = h7;
      for (let i = 0; i < 64; i++) {
        const t1 = (l + (((f >>> 6) | (f << 26)) ^ ((f >>> 11) | (f << 21)) ^ ((f >>> 25) | (f << 7))) + ((f & g) ^ (~f & k)) + RKI[i] + X[i]) | 0, t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
        l = k; k = g; g = f; f = (e + t1) | 0; e = d; d = c; c = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + c) | 0; h2 = (h2 + d) | 0; h3 = (h3 + e) | 0; h4 = (h4 + f) | 0; h5 = (h5 + g) | 0; h6 = (h6 + k) | 0; h7 = (h7 + l) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }
  // 鍵的順序不影響結果
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    let s = ''; if (Array.isArray(v)) { for (const x of v) { const t = stable(x); s += (s && ',') + (t === undefined ? 'null' : t); } return `[${s}]`; }
    for (const k of Object.keys(v).sort()) { const t = stable(v[k]); if (t !== undefined) s += (s && ',') + JSON.stringify(k) + ':' + t; } return `{${s}}`;
  }
  /*
   * 一份回應的內容指紋。除了下面幾個欄位，紀錄裡的每個欄位都算進去：修訂序號、快照、成交種類、單位、市場……改一個就對不上。
   * 沒算進去的：我方自己的編號和收到時間（id、known、got）、證明和蓋章本身，這些另外由收件章綁住（intakeText）。
   * 撤回不能寫在資料自己身上（gone 拿掉就看不出來），要另存一筆 withdraw 紀錄，用這個指紋指名撤回哪一份內容
   */
  const FREE = new Set(['id', 'known', 'got', 'proof', 'stamp', 'gone']);
  const contentHash = r => sha256(stable(Object.fromEntries(Object.entries(r).filter(([k]) => !FREE.has(k)))));
  // 核准的權威要驗的原文。證明：除了簽記以外的每一欄；中介紀錄：除了蓋章以外的每一欄，連得知時間都算
  const sealText = ({ seal, ...p }) => stable(p), who = s => [s && s.issuer, (s && s.version) || null], stampText = ({ stamp, ...r }) => stable([r, ...who(stamp)]);
  // 收件章：把「哪一份內容、哪一個編號、幾點收到、帶著哪一份證明」綁在一起。改了收到時間或編號，章就對不上，不能倒填
  const intakeText = (r, hash) => stable(['intake', r.type, r.id, r.known, r.got == null ? null : r.got, hash || contentHash(r), (r.proof && r.proof.seal) || null, r.gone == null ? null : r.gone, ...who(r.stamp)]);
  // 場次身分：市場、日期、一般交易。盤中就能核對，不必等收盤紀錄
  const sessionOf = (market, day) => `${market}:${day}:regular`;

  /*
   * 版本鏈。同一件事的每次改版各存一筆 {v 版本編號, known 我方得知時間, published? 官方公布時間, supersedes 取代哪一版}。
   * 站在時間 t：只看當時已得知的版本，順著「取代」找到唯一的最新版。不是取最後收到的。
   * 缺了被取代的那一版、兩版搶著取代同一版、繞圈、公布時間比得知時間晚：都分不出哪一版才對，回傳 why
   */
  function chainAt(list, t) {
    const seen = (list || []).filter(x => num(x.known) && x.known <= t);
    if (!seen.length) return { none: true };
    if (seen.some(x => x.published != null && !(num(x.published) && x.published <= x.known))) return { why: 'time' };
    const ids = new Set(seen.map(x => x.v)), over = seen.filter(x => x.supersedes != null).map(x => x.supersedes);
    if (ids.size !== seen.length || over.some(v => !ids.has(v)) || new Set(over).size !== over.length) return { why: 'chain' };
    const root0 = seen.filter(x => x.supersedes == null);
    if (root0.length !== 1) return { why: 'chain' };
    // 從唯一的第一版一路接上來，每一版都要接得到。自成一圈、跟主線不相連的也算斷鏈
    const next = new Map(seen.filter(x => x.supersedes != null).map(x => [x.supersedes, x])); let x = root0[0], n = 1;
    while (next.has(x.v)) { const y = next.get(x.v); if (x.published != null && y.published != null && y.published < x.published) return { why: 'time' }; x = y; n++; }
    if (n !== seen.length) return { why: 'chain' };
    return { at: x, since: Math.max(...seen.map(x => x.known)) };
  }

  // 價格：以十進位字串保存。回傳 {v 字串, n 數字}、{none} 沒有值、{bad} 不合法。不把空白當成 0，也不猜
  const NONE = new Set(['', '-', '--', '---', '除權', '除息', '除權息', 'null', 'N/A']);
  function price(raw) {
    if (raw == null || (typeof raw === 'string' && NONE.has(raw.trim()))) return { none: true };
    if (typeof raw !== 'number' && typeof raw !== 'string') return { bad: true };
    let s = String(raw);
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    const m = /^(0|[1-9]\d*)(?:\.(\d{1,4}))?$/.exec(s);
    if (!m) return { bad: true };
    const f = (m[2] || '').replace(/0+$/, ''), v = m[1] + (f ? '.' + f : ''), n = Number(v);
    return n > 0 && n < 1e7 ? { v, n } : { bad: true };
  }

  // 時間：單位一定要由來源契約寫明，不靠位數猜。day 是同一份回應的交易日，換算後對不上就不收
  const UNIT = { s: 1000, ms: 1, us: 1 / 1000 };
  const dayOf = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
  const realDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
  function time(raw, unit, day) {
    let ms = null;
    if (UNIT[unit]) { if (Number.isSafeInteger(raw) && raw > 0) ms = Math.floor(raw * UNIT[unit]); }
    else if (unit === 'iso') { if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(raw)) ms = Date.parse(raw); }
    else return { why: 'unit' };
    if (!num(ms) || ms < Date.parse('1990-01-01') || ms > Date.parse('2100-01-01')) return { why: 'time' };
    return day && dayOf(ms) !== day ? { why: 'day' } : { ms };
  }
  // 時鐘檢查只能拿「伺服器時間」來比。最後成交、報價更新時間不是伺服器時間，不能代替
  function clock(server, local, kind) {
    if (kind !== 'server' || !num(server) || !num(local)) return { ok: false, why: 'uncheckable' };
    return Math.abs(server - local) <= 5000 ? { ok: true } : { ok: false, why: 'skew' };
  }

  /*
   * 終值證明。只有兩種：
   *   甲 official  官方當日收盤資料，只能證明日線
   *   乙 supplier  供應商正式承諾
   * 兩種都要在來源表登錄、由 Manson 核准、版本相同、沒有停用或到期。正式的來源表（REGISTRY）是空的
   * 報價更新時間、已有下一根、isClose、隔日重抓相同、已過 16:30……一律是觀察，不是證明。
   * rec: 一筆收到的資料；slot: 哪一根（end 是實際收盤）；回傳 {src, level, contract} 或 {why}
   * 收棒終點 ≤ 證明涵蓋到 ≤ 收到行情的時間 ≤ 可以採用的時間。證明晚到（rec.got 是行情先收到的時間），就從證明到的那一刻起才採用
   */
  const NEED = ['kind', 'publisher', 'dataset', 'endpoint', 'symbol', 'day', 'from', 'to', 'scope', 'session', 'version', 'revision', 'doc', 'evidence', 'market', 'contract', 'contractVersion', 'hash', 'seal'];
  // 資料不能自己宣稱可信
  const CLAIM = ['src', 'trusted', 'noproof', 'arr', 'ev', 'verified', 'testMode', 'fakeMode', 'synthetic', 'approvedBy'], claims = r => CLAIM.some(k => r[k] !== undefined) || [r.proof].concat(r.rows).some(x => x && CLAIM.some(k => x[k] !== undefined));
  function prove(rec, slot, contracts, sess, market, hash) {
    const p = rec.proof;
    if (claims(rec)) return { why: 'preset', violation: true };   // 呼叫的人不能自己填涵蓋時間
    if (!p || NEED.some(k => p[k] == null || p[k] === '')) return { why: 'noproof' };
    if (p.symbol !== rec.symbol || p.market !== market || p.hash !== (hash || contentHash(rec)) || p.dataset !== rec.dataset || p.endpoint !== rec.endpoint || p.day !== slot.day || p.scope !== 'regular') return { why: 'noproof' };
    if (!num(p.from) || !num(p.to) || p.from > slot.start || p.to < slot.end || p.to > (num(rec.got) ? rec.got : rec.known) || rec.got > rec.known) return { why: 'noproof' };
    if (p.session !== sessionOf(market, slot.day)) return { why: 'noproof' };                 // 每一根都要是這個市場、這一天的一般交易
    if (slot.tail && !(sess && sess.state === 'closed' && sess.close === slot.end && p.closing === sess.id && sess.known <= rec.known)) return { why: 'noproof' };
    if (p.kind !== 'supplier' && p.kind !== 'official') return { why: 'noproof' };
    const l = (contracts || []).filter(x => x.id === p.contract && x.version === p.contractVersion), c = l.length === 1 ? l[0] : null;
    if (!c || c.kind !== p.kind || c.approvedBy !== 'Manson' || !c.commitment || c.counterexample || !c.tfs.includes(rec.tf) || !within(c, market, rec.symbol) || c.publisher !== p.publisher || c.dataset !== rec.dataset || c.endpoint !== rec.endpoint || c.scope !== p.scope || !(c.known <= rec.known) || (c.disabled != null && !(rec.known < c.disabled)) || (c.until != null && !(rec.known < c.until))) return { why: 'noproof' };
    // 單位、資料版本、文件都以核准的契約為準，不是資料說了算；證明本身要由契約指定的權威驗過，自己算得出指紋不算
    if (!c.unit || (rec.type === 'bars' && rec.unit !== c.unit) || !c.format || p.version !== c.format || !c.doc || p.doc !== c.doc || typeof c.verify !== 'function' || c.verify(sealText(p), p.seal) !== true) return { why: 'noproof' };
    const rev = c.numbered === true && p.revision === 'numbered' && Number.isSafeInteger(rec.rev) ? rec.rev : null;   // 契約有編號制度，而且序號在驗過的內容裡，才算正式修訂
    if (p.kind === 'official') return rec.tf === 'd1' && slot.tail && p.status === 'published' ? { src: p.to, level: '甲', contract: c.id, terms: c, rev } : { why: 'noproof' };
    return { src: p.to, level: '乙', contract: c.id, terms: c, rev };
  }

  /*
   * 中介紀錄（商品、日曆、場次、公司事件、核對範圍、對帳、人工確認）也要有核准的發出者蓋章，不能因為欄位齊全就相信。
   * 發出者登錄在同一張來源表：{kind:'issuer', id, version, types 能發哪些紀錄, markets 能管哪些市場, symbols 能管哪些商品（null＝全市場，要明寫）, from、until? 有效期間, disabled? 停用時間, person? 代表哪個人, approvedBy, verify}。
   * 回傳 ok 可以用、forged 沒蓋章或章不對、scope 章是真的但沒有權限發這種紀錄、expired 發出時不在有效期間、off 站在 t 已經停用
   * 停用跟到期不同：到期只是不能再發新的；停用是不再相信這個發出者，從那一刻起它發過的全部不算（停用以前的回看不變）
   */
  const FACTS = ['symbol', 'calendar', 'session', 'event', 'check', 'recon', 'withdraw'], HUMAN = ['lost', 'checked'], INTAKE = ['bars', 'noTrade', 'proof', 'try'];
  // 限定商品的權限管不到整個市場：紀錄沒寫商品（全市場的場次、日曆、核對範圍）時，要明寫 symbols: null 才算有全市場權限
  const within = (c, market, symbol) => (!c.markets || c.markets.includes(market)) && (symbol == null ? c.symbols === null : !c.symbols || c.symbols.includes(symbol));
  function stamped(r, issuers, t, hash) {
    const s = r.stamp, l = s ? issuers.filter(x => x.id === s.issuer && x.version === s.version) : [], c = l.length === 1 ? l[0] : null, text = () => (INTAKE.includes(r.type) ? intakeText(r, hash) : stampText(r));
    if (!c || !c.version || c.approvedBy !== 'Manson' || typeof c.verify !== 'function' || c.verify(text(), s.seal) !== true) return 'forged';
    if (!(c.types || []).includes(r.type) || (HUMAN.includes(r.type) && !(c.person && r.by === c.person)) || !Array.isArray(c.markets) || !within(c, r.market, r.type === 'symbol' ? r.code : r.symbol)) return 'scope';
    if (!num(c.from) || !(r.known >= c.from) || (c.until != null && !(r.known < c.until))) return 'expired';
    return c.disabled != null && !((t == null ? Infinity : t) < c.disabled) ? 'off' : 'ok';
  }

  const api = { chainAt, price, time, clock, prove, dayOf, realDay, NEED, REGISTRY, RULES, sha256, stable, contentHash, claims, sealText, stampText, intakeText, sessionOf, stamped, FACTS, HUMAN, INTAKE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.S1C = api;
})(typeof window !== 'undefined' ? window : globalThis);
