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
    const ev = o.events ? (typeof o.events === 'function' ? o.events(now) : o.events) : {}, says = v => (v.kind === 'event' ? ev[v.slot.day] || null : v.kind === 'block' ? v.why || null : [].concat(o.bars.get(v.slot.start) || []).filter(b => b.arr <= now).map(b => [b.ev, b.h, b.l, b.c, b.rev, b.gone <= now]).sort((p, q) => (JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)).concat([[K.spans((o.noTrade || {})[v.slot.start]).some(([a, b]) => a <= now && !(b <= now && b != null))]]));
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
  /*
   * 一輪警戒自己的證據。亮起時已經收完、而且已有可信答案的棒：只看亮起那一刻的樣子。
   * 亮起以後才收完（或亮起時還沒收到）的棒：只認第一次收到的可信答案，之後的更正不改寫（更正只記成「資料有爭議」）。第一次的答案後來被撤回，才改用還沒撤回的下一個，
   * 但那個替代版本不算準時收到，要等再下一次準時收盤才可能結案。公告：第一次正式公告照用（R1），亮起以後的更正和撤回不看
   * first：亮起以後收完的每一根，準時收到第一個答案沒有
   * less：假裝這幾則亮起以後才第一次公告的事件不存在（給 R1 做對照）
   */
  function asBorn(o, r, now, less) {
    const t = r.born, bars = new Map(), noTrade = {}, first = new Map(), list = v => [].concat(v || []), out = b => b.gone != null && b.gone >= b.arr && b.gone <= now;
    new Set([...o.bars.keys(), ...Object.keys(o.noTrade || {}).map(Number)]).forEach(k => {
      const day = K.ymdOf(k), all = K.slotsOf(day, o.tf), s0 = all.find(x => x.start === k); if (!s0) return;
      const q = o.sess && s0 === all[all.length - 1] ? o.sess(day, now) : null, s = q && q.state === 'closed' ? { ...s0, end: q.close } : s0, v = list(o.bars.get(k)).filter(b => b.arr <= now), nt = K.spans(o.noTrade && o.noTrade[k]).filter(([a]) => a <= now);
      const at = (l, m, x) => { const y = K.resolve({ bars: new Map([[k, l]]), noTrade: { [k]: m } }, s, x); return !!(y.bar || y.skip); };
      let l = v.filter(b => b.arr <= t).map(b => (b.gone > t ? { ...b, gone: undefined } : b)), m = nt.filter(([a]) => a <= t).map(([a, b]) => [a, b > t ? null : b]);
      if (s.end > t || !at(l, m, t)) {
        const sure = (l, m) => [...new Set(l.map(b => b.arr).concat(m.map(([a]) => a)))].sort((a, b) => a - b).find(x => at(l, m, x));
        const l1 = v.filter(b => !out(b)), m1 = nt.filter(([, b]) => !(b != null && b <= now)), c = sure(l1, m1), c0 = sure(v.map(b => ({ ...b, gone: undefined })), nt.map(([a]) => [a, null]));
        l = c == null ? l1 : l1.filter(b => b.arr <= c); m = c == null ? m1 : m1.filter(([a]) => a <= c);
        first.set(k, c != null && c === c0 && c <= s.end + (o.lag || 0) * K.MIN);
      }
      if (l.length) bars.set(k, l); if (m.length) noTrade[k] = m;
    });
    const ev = o.events, born = typeof ev === 'function' && ev.capped ? (g => Object.assign(x => g(t)(x), { turns: ev.turns.filter(v => (!v.fix || v.at <= t) && !(less && less.includes(v.event) && v.at > t)), capped: c => g(Math.min(c, t)), times: ev.times }))(less ? c => ev.less(c, less) : ev.capped) : ev;
    return { o: { ...o, bars, noTrade, events: born }, first };
  }
  // 同一段、可信地算到了首次失守的那一根，才回傳那一段；算不到、待核都是 null
  const reach = (o, r, now) => { const l = segs(C.diagnose(o, now)).filter(([p]) => p === r.part), y = l.length ? l[0][1] : null, i = y && y.sn.code !== 'pending' ? y.seq.findIndex(b => b.start === r.start) : -1; return i < 0 ? null : { y, fell: (y.snaps[i].events || []).some(e => e.type === 'lost' && e.s > 0) }; };
  /*
   * 照原規則真的修復或反轉，而且最後那一根是準時收到的，才結束。算不到、待核、最後一根是補來的：都保留。回傳 {rule, by 依據}
   * 核心的 void 有兩種意思，要分開：「還在失守，沒有修復」和「從頭就沒有這次失守」。前一種一律保留。
   * 後一種只有 R1 可以結案：亮起以後才第一次正式公告、生效日不晚於失守那一根；而且拿掉這些公告重算，原本的失守就會回來。
   * 做不到這個對照，就證明不了是公告造成的，保留
   */
  function ownEnd(o, r, now) {
    if (!o || r.born == null) return null;
    const b = asBorn(o, r, now), w = reach(b.o, r, now); if (!w) return null;
    if (!w.fell) {
      const ev = b.o.events, day = K.ymdOf(r.start), ids = [...new Set(((ev && ev.turns) || []).filter(v => v.event != null && !v.fix && v.at > r.born && v.at <= now && v.day <= day).map(v => v.event))].sort();
      const fell = out => { const z = reach(asBorn(o, r, now, out).o, r, now); return !!z && z.fell; };
      if (!ids.length || !fell(ids)) return null;
      const one = ids.filter(id => fell([id])); return { rule: 'void', by: { event: one.length ? one : ids } };
    }
    const y = w.y, f = C.fate(y, r.start); if (f.rule === 'void' || (y.last && b.first.has(y.last.start) && !b.first.get(y.last.start))) return null;
    return { rule: f.rule, by: { bar: f.bar.start, ev: f.bar.ev || null, last: y.last.start } };
  }
  function update(reg, card, inp, now) {
    const old = reg || { rounds: {}, notes: [] }, rounds = { ...old.rounds }, list = active(card), here = new Map(list.map(a => [a.key, a])), bad = [];
    const push = (key, r, state, why, by) => { rounds[key] = { ...r, state, log: r.log.concat({ at: now, state, gen: r.gen, why, ...(by ? { by: { key, id: r.id, ...by } } : {}) }) }; };      // by：結案依據，連到原警戒、哪一根收盤或哪一則公告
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
      if (r.own || r.heir) { const why = ownEnd(inp && inp[r.tf], r, now); if (why) push(key, r, '結束', `自己的原始資料加上之後準時的收盤：${why.rule}`, why.by); else keep(key, r, '更正後只認自己的證據'); return; }
      const x0 = { d1: card.raw.d, h1: card.raw.h, m15: card.raw.m }[r.tf], seg = x0 && segs(x0).find(([p]) => p === r.part), y = seg && seg[1], done = y && y.done.find(d => d.k === r.start);
      if (!done && !(y && y.last && y.last.start >= r.start && y.seq.some(b => b.start === r.start))) { keep(key, r, '目前算不到這一根'); return; }
      const f = done ? done.fate : C.fate(y, r.start), other = f.rule === 'void' && list.filter(b => b.tf === r.tf && b.part === r.part && !b.held), heir = other && other.length === 1 && !old.rounds[other[0].key] ? other[0] : null;
      if (other && other.length) {
        keep(key, r, '更正後只認自己的證據'); rounds[key] = { ...rounds[key], own: true, ...(heir ? { heir: { key: heir.key, id: rounds[heir.key].id, gen: rounds[heir.key].gen } } : {}) };
        if (heir) rounds[heir.key] = { ...rounds[heir.key], from: [...new Set((rounds[heir.key].from || []).concat(r.id))] };
      } else if (done || f.rule !== 'void') {
        // 卡片上看起來已經修復，還要用這一輪自己的證據再算一次：只靠收完以後才更正的數字，不能結案
        const own = ownEnd(inp && inp[r.tf], r, now);
        if (own) push(key, r, '結束', done ? `更正：${own.rule}` : own.rule, own.by); else { keep(key, r, '更正後只認自己的證據'); rounds[key] = { ...rounds[key], own: true }; }
      } else bad.push(key);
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
