/*
 * 多週期趨勢診斷：判斷引擎（共同規格 v1.0，30e）
 * ------------------------------------------------------------
 * 只負責「算」。不抓資料、不畫畫面、不發通知、不讀持倉。
 * 一次吃一根「已收完」的 K 棒，算完就回傳當下的狀態，所以不可能用到後面的棒。
 *
 * 1. 價格全部換成整數單位（1 元 = 1 億單位），避免小數尾差讓「剛好等於」判錯。
 * 2. 上升、下降共用同一段程式：s = 1 是上升，s = -1 是下降（價格乘上 s，高低自動互換）。
 *    以下註解都用上升來說明，下降全部顛倒。
 * 3. PL = 保護低點、H = 本段最高、d = 緩衝 δ（0.1A）、e = 容差（0.25A）、A = ATR20。
 */
(function (root) {
  'use strict';
  const RULE = 'v1.0';
  const UNIT = 1e8;
  const CLOCK = 40;                       // 失守後最多等 40 根
  const toU = x => Math.round(x * UNIT);
  const fromU = u => u / UNIT;
  // 價格能不能安全換成整數單位：要是有限的正數、小數不超過 8 位、換算後還在可精確計算的範圍
  const validPrice = x => typeof x === 'number' && Number.isFinite(x) && x > 0 && Number.isSafeInteger(toU(x) * 4) && toU(x) > 0 && Math.abs(x * UNIT - toU(x)) < 0.01;
  const validBar = b => validPrice(b.h) && validPrice(b.l) && validPrice(b.c) && b.h >= b.l && b.c <= b.h && b.c >= b.l;
  // 波幅取到 20 個單位的整數倍，這樣 A/4、A/10、A/2 都還是整數
  const roundA = a => Math.round(a / 20) * 20;
  // 整數 × 分子 ÷ 分母，四捨五入（公司事件換算用）
  function mulFrac(u, num, den) {
    const n = BigInt(u) * BigInt(num), d = BigInt(den), neg = n < 0n, a = neg ? -n : n;
    const q = (a * 2n + d) / (d * 2n);
    return Number(neg ? -q : q);
  }

  function create(opt) {
    opt = opt || {};
    let fixedA = opt.fixedA ? roundA(toU(opt.fixedA)) : null;   // 手算假例用的固定波幅
    const B = [];            // 已收完的棒（整數單位）
    let P = [];              // 有效轉折 {k:'H'|'L', p, i, known, A}
    let atr = null, seed = 0;
    let trend = null;        // {s, phase:'prelim'|'unheld'|'est', PL, d, seg, segStart, tri, brk, origin, since}
    let ep = null;           // 這一輪失守 {s, PL, d, H, A0, t0, est, side, crashed, voided:Set}
    let risks = [];          // 逾時後還沒修復的風險，一輪一筆，用起始棒 t0 分辨 {s, PL, H, d, t0, crashed}
    let minIdx = -1;         // 逾時重建只能用這根以後的轉折
    let box = null, boxFrom = -1;
    let frozen = null, last = null, lastA = null;

    const lo = s => (s > 0 ? 'L' : 'H'), hi = s => (s > 0 ? 'H' : 'L');
    const top = (s, b) => (s > 0 ? b.h : -b.l);     // 這根往「有利方向」的極值
    const segMax = (s, from, to) => { let m = -Infinity; for (let i = from; i <= to; i++) m = Math.max(m, top(s, B[i])); return m; };

    // 除權息、減資、分割：把所有已知價位一次換到新尺度
    function rescale(f) {
      const m = u => mulFrac(u, f.num, f.den);
      B.forEach(b => { b.h = m(b.h); b.l = m(b.l); b.c = m(b.c); });
      const mp = p => ({ ...p, p: m(p.p), A: roundA(m(p.A)) });
      P = P.map(mp);
      if (atr != null) atr = roundA(m(atr));
      seed = m(seed);
      if (fixedA) fixedA = roundA(m(fixedA));
      const seen = new Set();
      [trend, ep, box, ...risks].forEach(o => {
        if (!o || seen.has(o)) return;
        seen.add(o);
        ['PL', 'd', 'H', 'A0', 'seg', 'e', 'hi', 'lo'].forEach(k => { if (o[k] != null) o[k] = m(o[k]); });
      });
      if (trend && trend.tri) trend.tri = trend.tri.map(mp);
    }

    // 新方向真正確立時，接管同方向的舊警戒；反方向的不動
    function takeover(s, log) {
      risks = risks.filter(r => { if (r.s === s) log('riskCleared', { s: r.s, t0: r.t0, why: 'takeover' }); return r.s !== s; });
    }

    // 事件已生效、但當天還沒有完成的棒：只換尺度，不製造新棒，狀態和結構時間都不變
    function rebase(adj) {
      if (frozen) return last;
      if (adj.unknown) return step({ adj });
      rescale(adj);
      if (!last || last.code === 'pending') return last;
      lastA = roundA(mulFrac(lastA, adj.num, adj.den));
      return (last = { ...snapshot(last.t, B[B.length - 1].c, lastA, last.events, last.just), rebased: true });
    }

    // 2/2 轉折：右邊第二根收完才知道。左邊要嚴格較高（低），右邊等高算先出現的
    function updatePivots(t, A) {
      if (t < 4) return;
      const m = t - 2, h = B[m].h, l = B[m].l;
      const isH = h > B[m - 1].h && h > B[m - 2].h && h >= B[m + 1].h && h >= B[m + 2].h;
      const isL = l < B[m - 1].l && l < B[m - 2].l && l <= B[m + 1].l && l <= B[m + 2].l;
      if (isH === isL) return;             // 都不是，或同一根又高又低（先後不明，兩個都不用）
      const q = { k: isH ? 'H' : 'L', p: isH ? h : l, i: m, known: t, A };
      const z = P[P.length - 1];
      if (!z) P.push(q);
      else if (z.k === q.k) { if (isH ? q.p > z.p : q.p < z.p) P = P.slice(0, -1).concat(q); }
      else if (Math.abs(q.p - z.p) >= A / 2) P.push(q);   // 至少 2e = 0.5A，不夠就略過
    }

    // 最近一組「低一、高一、低二」；低二之後若已有一個高點，三點仍算數
    function triple(s) {
      const q = P.filter(v => v.i >= minIdx);
      let n = q.length - 1;
      if (n >= 0 && q[n].k !== lo(s)) n--;
      return n >= 2 ? q.slice(n - 2, n + 1) : null;
    }
    // 三點是否合格，用低二得知時的波幅決定，之後波幅變了也不重算
    function validTriple(s) {
      const q = triple(s);
      return q && s * q[2].p > s * q[0].p + q[2].A / 4 ? q : null;
    }

    // 這一輪最新的反彈高點和它前面的最低點。只看最新一個，不挑有利的
    function pairOf() {
      const s = ep.s, inEp = P.filter(q => q.i >= ep.t0);
      const highs = inEp.filter(q => q.k === hi(s));
      const x = highs[highs.length - 1];
      const lowsAll = inEp.filter(q => q.k === lo(s) && s * q.p < ep.PL - ep.d);
      const none = lowsAll.length ? 'needRebound' : 'needLow';
      if (!x) return { ok: false, why: none };
      const lows = lowsAll.filter(q => q.i < x.i);
      if (!lows.length) return { ok: false, why: none, H: x };
      const L = lows.reduce((a, q) => (s * q.p < s * a.p ? q : a));
      if (ep.voided.has(x.i)) return { ok: false, why: 'voided', L, H: x };
      const Hx = s * x.p, Lx = s * L.p;
      if (!(Hx < ep.H - ep.A0 / 4)) return { ok: false, why: 'tooHigh', L, H: x };
      if (!(Hx - Lx >= ep.A0 / 2)) return { ok: false, why: 'tooSmall', L, H: x };
      return { ok: true, L, H: x };
    }

    function step(bar) {
      const ev = [], log = (type, o) => ev.push({ type, ...o });
      // ── 1. 資料檢查：缺棒、因子不明就停在最後可信狀態 ──
      const why = frozen || (bar.gap ? 'gap' : bar.adj && bar.adj.unknown ? 'factor' : !validBar(bar) ? 'bad' : null);
      if (why) { frozen = why; return (last = { ...(last || {}), code: 'pending', pending: why, lastGood: last && last.code !== 'pending' ? last : last && last.lastGood, events: [], just: null }); }
      if (bar.adj) { rescale(bar.adj); log('rescale', { num: bar.adj.num, den: bar.adj.den }); }

      const t = B.length, b = { h: toU(bar.h), l: toU(bar.l), c: toU(bar.c) }, prev = B[t - 1];
      B.push(b);
      const A = fixedA || atr;             // 結構判斷用「前一根」的波幅
      const tr = prev ? Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c)) : b.h - b.l;
      if (t < 20) { seed += tr; if (t === 19) atr = roundA(seed / 20); } else atr = roundA((atr * 19 + tr) / 20);
      // warm：缺口後的獨立參考段一定要先累積這麼多根，才開始判斷
      if (!A || t < (opt.warm || 0)) return (last = { code: 'pending', pending: 'warmup', t, c: b.c, events: ev, just: null, risks: [], levels: [] });

      // ── 2. 更新已得知的轉折 ──
      updatePivots(t, A);
      const c = b.c, d = A / 10;
      let just = null;

      // 逾時留下的風險：一輪一輪看，收盤越過「那一輪」的修復線才解除那一輪
      risks = risks.filter(r => { const fixed = r.s * c > r.H + r.d; if (fixed) log('riskCleared', { s: r.s, t0: r.t0, why: 'price' }); return !fixed; });

      if (ep) {
        const s = ep.s, x = s * c, n = t - ep.t0;
        P.forEach(q => { if (q.k === hi(s) && q.i > ep.t0 && t > q.i && x > s * q.p + ep.d) ep.voided.add(q.i); });
        if (x > ep.H + ep.d) {
          // ── 3. 完整修復（終局，同一根不再重開）──
          // 原本只到初步的，最多回到初步；若還沒站回突破線，就只能是「突破未維持」
          const back = ep.est ? 'est' : x > s * ep.trend.tri[1].p + ep.d ? 'prelim' : 'unheld';
          trend = { ...ep.trend, phase: back, seg: segMax(s, ep.trend.segStart, t), brk: ep.est ? ep.trend.brk : t, raiseFrom: t };
          ep = null; just = 'repair'; log('repair', { s, to: back });
        } else {
          // ── 4. 再次失守、收回（同一輪，不重新計時）──
          if (x > ep.PL + ep.d && ep.side === 'out') { ep.side = 'in'; log('reclaim', { s, n }); }
          else if (x < ep.PL - ep.d && ep.side === 'in') { ep.side = 'out'; log('relost', { s, n }); }
          // ── 5. 反轉確認 ──
          const pr = pairOf();
          if (pr.ok && x < s * pr.L.p - ep.d) {
            log('reversal', { s: -s, PH: pr.H.p, L: pr.L.p, est: ep.est, n });
            trend = { s: -s, phase: 'est', PL: -s * pr.H.p, PLpv: { i: pr.H.i, known: pr.H.known }, d, segStart: pr.H.i, seg: segMax(-s, pr.H.i, t), brk: t, origin: ep.est ? 'reversal' : 'condition', since: t };
            takeover(-s, log);
            ep = null; just = 'reversal';
          } else {
            // ── 6. 急跌只是提示 ──
            const cr = x < ep.PL - 2 * ep.A0;
            if (cr && !ep.crash) log('crash', { s, n });
            ep.crash = cr; ep.crashed = ep.crashed || cr;
            // ── 7. 第 40 根結算 ──
            if (n >= CLOCK) {
              risks = risks.concat({ s, PL: ep.PL, H: ep.H, d: ep.d, t0: ep.t0, crashed: ep.crashed });
              minIdx = ep.t0; ep = null; trend = null; just = 'timeout'; log('timeout', { s });
            }
          }
        }
      } else if (trend && trend.s * c < trend.PL - trend.d) {
        // ── 首次失守：這根的最高也算進 H，然後全部鎖住 ──
        const s = trend.s, H = Math.max(trend.seg, top(s, b));
        ep = { s, PL: trend.PL, d: trend.d, H, A0: A, t0: t, est: trend.phase === 'est', side: 'out', crash: s * c < trend.PL - 2 * A, voided: new Set(), trend };
        ep.crashed = ep.crash; just = 'lost'; log('lost', { s, est: ep.est });
        if (ep.crash) log('crash', { s, n: 0 });
      } else {
        // ── 沒有失守事件，才輪到一般的啟動、確立、上移 ──
        if (trend) {
          const s = trend.s, x = s * c;
          trend.seg = Math.max(trend.seg, top(s, b));
          if (trend.phase === 'prelim') {
            const h1 = s * trend.tri[1].p;
            if (x <= h1 + trend.d) { trend.phase = 'unheld'; just = 'unheld'; log('unheld', { s }); }
            else if (P.some(q => q.k === hi(s) && q.i >= trend.brk && s * q.p > h1 + trend.e)) {
              trend.phase = 'est'; trend.since = t; just = 'est'; log('est', { s });
              takeover(s, log);
            }
          } else if (trend.phase === 'est') {
            // 保護上移：已知本段新高 → 已知更高低點 → 之後收盤越過那個新高；下一根生效
            // 失守過又修復的，新高可以從修復那根起算，但確認和上移一定在它之後；受損前的轉折不能拿來拼
            const hs = P.filter(q => q.k === hi(s) && q.i >= trend.segStart);
            const hm = hs.length && hs.reduce((a, q) => (s * q.p > s * a.p ? q : a));
            const fresh = hm && hm.i >= (trend.raiseFrom == null ? trend.segStart : trend.raiseFrom);
            const ls = fresh ? P.filter(q => q.k === lo(s) && q.i > hm.i) : [];
            if (ls.length) {
              const lm = ls.reduce((a, q) => (s * q.p < s * a.p ? q : a));
              if (s * lm.p > trend.PL && t > lm.known && x > s * hm.p + trend.d && s * lm.p - d >= trend.PL - trend.d) {
                trend.PL = s * lm.p; trend.PLpv = { i: lm.i, known: lm.known }; trend.d = d; log('raise', { s, PL: lm.p });
              }
            }
          }
        }
        if (!trend || (trend.phase === 'unheld' && just !== 'unheld')) {
          for (const s of [1, -1]) {
            const old = trend && trend.s === s ? trend : null;
            const q = validTriple(s);
            // 同一組三點沿用已鎖的數值；出現新的有效三點才取代
            const same = old && (!q || (q[1].i === old.tri[1].i && q[2].i === old.tri[2].i) || q[2].i < old.tri[2].i);
            const cand = same ? { ...old } : q ? { s, tri: q, e: q[2].A / 4, d: q[2].A / 10, PL: s * q[2].p, PLpv: { i: q[2].i, known: q[2].known }, segStart: q[2].i } : null;
            if (!cand) continue;
            if (s * c > s * cand.tri[1].p + cand.d) {
              trend = { ...cand, s, phase: 'prelim', seg: segMax(s, cand.segStart, t), brk: t, origin: 'start', since: t };
              just = 'prelim'; log('prelim', { s, again: !!same }); break;
            }
            // 新三點的低點若已經被跌破，不能拿來當新的保護，繼續看舊的
            if (old && !same && s * c >= cand.PL - cand.d) { trend = { ...cand, phase: 'unheld', seg: segMax(s, cand.segStart, t), origin: 'start', since: t }; log('newCandidate', { s }); }
          }
        }
      }

      // ── 區間整理附註：只在方向未明時 ──
      const unclear = !ep && (!trend || trend.phase === 'unheld');
      if (!unclear) { box = null; boxFrom = t; }
      else if (box && (c > box.hi + box.d || c < box.lo - box.d)) { box = null; boxFrom = t; }
      else if (!box) {
        const q = P.filter(v => v.i > boxFrom && v.i >= minIdx).slice(-4);
        if (q.length === 4) {
          const h = Math.max(q[0].p, q[1].p), l = Math.min(q[0].p, q[1].p), e = q[1].A / 4, bd = q[1].A / 10;
          let inside = q.every(v => v.p <= h + e && v.p >= l - e);
          for (let i = q[1].i; inside && i <= t; i++) if (B[i].c > h + bd || B[i].c < l - bd) inside = false;
          if (inside) box = { hi: h, lo: l, d: bd, from: q[0].i };
        }
      }
      return (last = snapshot(t, c, A, ev, just));
    }

    function snapshot(t, c, A, ev, just) {
      lastA = A;
      let code = 'none', s = 0;
      if (ep) { s = ep.s; code = ep.side === 'in' ? 'reclaimed' : ep.crash ? 'crash' : 'lost'; }
      else if (trend) { s = trend.s; code = trend.phase; }
      const z = P[P.length - 1];
      const pullback = code === 'est' && !!z && z.i >= trend.segStart && z.k === hi(s) && s * c < s * z.p;
      const lv = levels(c);
      return {
        rule: RULE, t, c, A, code, s, just, events: ev, pullback,
        est: ep ? ep.est : !!trend && trend.phase === 'est',
        origin: trend && !ep ? trend.origin : null, since: trend && !ep ? trend.since : null,
        n: ep ? t - ep.t0 : null, crashed: ep ? ep.crashed : false,
        PL: ep ? s * ep.PL : trend ? s * trend.PL : null,
        PLpv: ep ? { ...ep.trend.PLpv } : trend ? { ...trend.PLpv } : null,
        H: ep ? s * ep.H : trend ? s * trend.seg : null,
        d: ep ? ep.d : trend ? trend.d : null, A0: ep ? ep.A0 : null, t0: ep ? ep.t0 : null,
        tri: trend && trend.tri ? trend.tri.map(q => ({ ...q })) : null,
        pair: ep ? pairOf() : null,
        box: box && { ...box }, risks: risks.map(r => ({ s: r.s, PL: r.s * r.PL, H: r.s * r.H, d: r.d, t0: r.t0, crashed: r.crashed, line: r.s * (r.H + r.d) })),
        pivots: P.slice(-60).map(q => ({ ...q })), levels: lv,
      };
    }

    // 往上、往下各一個「最近會改變結論」的收盤條件。
    // want: 1 = 收盤要高於（轉好方向）、-1 = 收盤要低於；incl = 剛好等於也算；沒有價位就給 miss（缺哪一步）
    function levels(c) {
      const out = [], add = (s, side, kind, thr, incl) => out.push({ want: s * side, kind, thr: s * thr, incl: !!incl });
      const miss = (s, side, m) => out.push({ want: s * side, miss: m });
      if (ep) {
        const s = ep.s, pr = pairOf();
        if (ep.side === 'in') { add(s, 1, 'repair', ep.H + ep.d); add(s, -1, 'relost', ep.PL - ep.d); }
        else {
          add(s, 1, 'reclaim', ep.PL + ep.d);
          if (pr.ok) add(s, -1, 'reversal', s * pr.L.p - ep.d); else miss(s, -1, pr.why);
        }
      } else if (trend) {
        const s = trend.s, x = s * c;
        if (trend.phase === 'est') {
          const hs = P.filter(q => q.k === hi(s) && q.i >= trend.segStart).map(q => s * q.p), m = hs.length ? Math.max(...hs) : null;
          if (m != null && x <= m + trend.d) add(s, 1, 'extend', m + trend.d); else miss(s, 1, 'needHigh');
          add(s, -1, 'lost', trend.PL - trend.d);
        } else {
          const h1 = s * trend.tri[1].p + trend.d;
          if (trend.phase === 'prelim') { miss(s, 1, 'needHigh2'); add(s, -1, 'unheld', h1, true); }
          else { add(s, 1, 'prelim', h1); add(s, -1, 'lost', trend.PL - trend.d); }
        }
      } else {
        [1, -1].forEach(s => {
          const q = validTriple(s);
          // 逾時當根不能重建：條件已經到了也要等下一根
          if (q && s * c > s * q[1].p + q[2].A / 10) miss(s, 1, 'nextBar');
          else if (q) add(s, 1, 'prelim', s * q[1].p + q[2].A / 10); else miss(s, 1, triple(s) ? 'needHigherLow' : 'needPoints');
        });
      }
      return out;
    }
    return { step, rebase, bars: B };
  }

  // 從頭算到最後一根，回傳每一根當下的狀態
  function run(bars, opt) { const e = create(opt); return bars.map(b => e.step(b)); }

  const api = { RULE, UNIT, toU, fromU, mulFrac, validPrice, validBar, create, run };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TREND = api;
})(typeof window !== 'undefined' ? window : this);
