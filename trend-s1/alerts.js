/*
 * S1 轉接層 7：警戒的固定身分、世代、已看過註記（30w V4 第 15–17 點、V6 方案一）。純函式。
 * 只有註記，沒有「解除」功能。已看過是另一個欄位，不改風險、方向或排序。
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports, C = node ? require('./card.js') : root.TCARD, K = node ? require('./bars.js') : root.TBARS;
  const segs = x => [['main', x], ...(function walk(r) { return r ? [...r.prior, r].map(p => [`ref@${p.slot.start}`, p]) : []; })(x.ref)];

  // 目前還亮著的每一輪：主段、參考段分開算
  function active(card) {
    const out = [];
    [card.raw.d, card.raw.h, card.raw.m].filter(Boolean).forEach(x => segs(x).forEach(([part, y]) => {
      const held = new Map((y.held || []).map(h => [h.k, h])), all = new Map([...C.alerts(y)].concat([...held].map(([k, h]) => [k, { bar: h.bar }])));
      all.forEach((a, k) => out.push({ key: `${card.seg}|${y.tf}|${part}|${k}`, tf: y.tf, part, k, bar: a.bar, held: held.get(k) || null, x: y }));
    }));
    return out;
  }
  // 這一輪依賴的證據：首次失守那根以前有沒有被動過、公告和對帳有沒有變，連變成什麼內容都記，不只記時間。之後的新棒不算
  function evidence(o, a, now) {
    const m = K.revisions(o, now).filter(v => v.kind === 'event' || v.kind === 'block' || v.slot.start <= a.k), c = (o.checked && Object.entries(o.checked).filter(([k]) => +k <= a.k).flatMap(([, v]) => v).filter(t => t <= now)) || [];
    const ev = o.events ? (typeof o.events === 'function' ? o.events(now) : o.events) : {}, says = v => (v.kind === 'event' ? ev[v.slot.day] || null : v.kind === 'block' ? v.why || null : [].concat(o.bars.get(v.slot.start) || []).filter(b => b.arr <= now).map(b => [b.ev, b.h, b.l, b.c, b.rev, b.gone <= now]).concat([[(o.noTrade || {})[v.slot.start] <= now]]));
    return JSON.stringify([m.map(v => [v.at, v.kind, v.slot.start, says(v)]), c.sort(), a.held ? [a.held.kind, a.held.at] : null]);
  }
  /*
   * reg: {rounds: {key: {id, gen, state, log[]}}, notes: []}，每次回傳新的一份，舊的不動
   * 警戒不見了，一定要說得出依哪條規則結束；說不出來就是違規（vanished），要整條線停下。
   * 三種情形不算結束，原輪保留：
   *   那一根現在算不到（來源停用、資料變短、換起算日、週期停用）
   *   原資料更正後，這一輪改成從別根開始：原輪留著，標成 own（只認自己的證據）。更正同時新出現的那一輪記在 heir，只供追查來歷
   * 承接的那一輪結束，不代表原輪結束。原輪要靠自己：只用它亮起時的資料、加上之後準時到的收盤重算，照原規則真的修復或反轉，才結束
   */
  // 拿掉這一輪亮起以後才對「當時已有的棒」做的更正、撤回和公告更正，其餘照舊
  function asBorn(o, r) {
    const t = r.born, bars = new Map(), slotEnd = k => { const s = K.slotsOf(K.ymdOf(k), o.tf).find(x => x.start === k); return s ? s.end : k; };
    o.bars.forEach((v, k) => { const l = [].concat(v).filter(b => b.arr <= t || slotEnd(k) > t).map(b => (b.arr <= t && b.gone > t ? { ...b, gone: undefined } : b)); if (l.length) bars.set(k, l); });
    const noTrade = Object.fromEntries(Object.entries(o.noTrade || {}).filter(([k, at]) => at <= t || slotEnd(+k) > t));
    const ev = o.events, born = typeof ev === 'function' && ev.capped ? Object.assign(x => ev.capped(t)(x), { turns: ev.turns.filter(v => !v.fix || v.at <= t), capped: c => ev.capped(Math.min(c, t)), times: ev.times }) : ev;
    return { ...o, bars, noTrade, events: born };
  }
  function ownEnd(o, r, now) {
    if (!o || r.born == null) return null;
    const x = C.diagnose(asBorn(o, r), now), list = segs(x).filter(([p]) => p === r.part);
    if (!list.length || list[0][1].sn.code === 'pending') return null;                         // 有任何待核、算不到今天，就不能結束
    const f = C.fate(list[0][1], r.start); return f.rule === 'void' ? null : f.rule;
  }
  function update(reg, card, inp, now) {
    const old = reg || { rounds: {}, notes: [] }, rounds = { ...old.rounds }, list = active(card), here = new Map(list.map(a => [a.key, a])), bad = [];
    const push = (key, r, state, why) => { rounds[key] = { ...r, state, log: r.log.concat({ at: now, state, gen: r.gen, why }) }; };
    list.forEach(a => {
      const r = rounds[a.key], ver = evidence(inp[a.tf], a, now), want = a.held ? '保留' : '亮著';
      if (!r) {
        const from = list.filter(b => b !== a && b.tf === a.tf && b.part === a.part && b.held && rounds[b.key]).map(b => rounds[b.key].id);
        push(a.key, { born: now, id: `${a.key}|${a.bar.ev || '-'}`, gen: 1, tf: a.tf, part: a.part, start: a.k, end: a.bar.end, log: [], ...(from.length ? { from } : {}) }, want, a.held ? a.held.kind : '首次失守');
      } else if (r.state === '結束') { const { heir, own, ...q } = r; push(a.key, { ...q, gen: r.gen + 1, born: now }, want, '重新亮起'); }
      else if (r.state !== want || r.heir || r.own) { const { heir, own, ...q } = r; push(a.key, q, want, a.held ? a.held.kind : '爭議結束'); }
      rounds[a.key] = { ...rounds[a.key], ver };
    });
    const keep = (key, r, why) => { if (r.state !== '保留' || r.log[r.log.length - 1].why !== why) push(key, r, '保留', why); if (!r.ver.endsWith('|' + why)) rounds[key] = { ...rounds[key], ver: r.ver.split('|')[0] + '|' + why }; };
    Object.entries(rounds).forEach(([key, r]) => {
      if (r.state === '結束' || here.has(key) || !key.startsWith(card.seg + '|')) return;
      if (r.own || r.heir) { const why = ownEnd(inp && inp[r.tf], r, now); if (why) push(key, r, '結束', `自己的原始資料加上之後準時的收盤：${why}`); else keep(key, r, '更正後只認自己的證據'); return; }
      const x0 = { d1: card.raw.d, h1: card.raw.h, m15: card.raw.m }[r.tf], seg = x0 && segs(x0).find(([p]) => p === r.part), y = seg && seg[1], done = y && y.done.find(d => d.k === r.start);
      if (!done && !(y && y.last && y.last.start >= r.start && y.seq.some(b => b.start === r.start))) { keep(key, r, '目前算不到這一根'); return; }
      const f = done ? done.fate : C.fate(y, r.start), other = f.rule === 'void' && list.filter(b => b.tf === r.tf && b.part === r.part && !b.held), heir = other && other.length === 1 && !old.rounds[other[0].key] ? other[0] : null;
      if (other && other.length) {
        keep(key, r, '更正後只認自己的證據'); rounds[key] = { ...rounds[key], own: true, ...(heir ? { heir: { key: heir.key, id: rounds[heir.key].id, gen: rounds[heir.key].gen } } : {}) };
        if (heir) rounds[heir.key] = { ...rounds[heir.key], from: [...new Set((rounds[heir.key].from || []).concat(r.id))] };
      } else if (done || f.rule !== 'void') push(key, r, '結束', done ? `更正：${f.rule}` : f.rule); else bad.push(key);
    });
    return { reg: { rounds, notes: old.notes }, vanished: bad };
  }
  // 已看過。要有另外核准的寫入權限；綁定當下的證據
  function note(reg, key, who, perms, now) {
    const r = reg.rounds[key];
    if (!(perms || []).includes('notes:write') || !who) return { ok: false, why: 'permission' };
    if (!r || r.state === '結束') return { ok: false, why: 'none' };
    if (reg.notes.some(n => n.key === key && n.gen === r.gen && n.ver === r.ver)) return { ok: true, reg };                       // 重複按只算一次
    return { ok: true, reg: { ...reg, notes: reg.notes.concat({ key, gen: r.gen, ver: r.ver, who, at: now }) } };
  }
  function view(reg) {
    const rows = Object.entries(reg.rounds).filter(([, r]) => r.state !== '結束').map(([key, r]) => ({ key, tf: r.tf, part: r.part, state: r.state, gen: r.gen, end: r.end, read: reg.notes.some(n => n.key === key && n.gen === r.gen && n.ver === r.ver) })).sort((a, b) => a.end - b.end);
    // 收成一行也一定有：警戒標示、幾輪、最早時間、還有幾輪沒看過
    return { rows, line: rows.length ? `警戒 ${rows.length} 輪仍在（${[['d1', '日線'], ['h1', '60 分鐘'], ['m15', '15 分鐘']].map(([k, w]) => [w, rows.filter(r => r.tf === k).length]).filter(([, n]) => n).map(([w, n]) => `${w} ${n}`).join('、')}），最早 ${K.ymdOf(rows[0].end).slice(5).replace(/^0/, '').replace('-0', '/').replace('-', '/')} ${K.hm(rows[0].end)}，${rows.some(r => !r.read) ? `${rows.filter(r => !r.read).length} 輪還沒看過` : '都已看過（只是註記，警戒沒有解除）'}` : '' };
  }
  const api = { active, update, note, view };
  if (node) module.exports = api; else root.S1N = api;
})(typeof window !== 'undefined' ? window : globalThis);
