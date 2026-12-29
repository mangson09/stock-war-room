/*
 * 診斷卡試用版的畫面。只讀公開行情，不讀密碼、不讀持股、不寫任何遠端資料、不發通知。
 */
{
  const WORKER = 'https://stock-proxy.mangshin.workers.dev', KEY = 'trendCodes', MAX = 12;
  const Y = (c, m) => `https://query1.finance.yahoo.com/v8/finance/chart/${c}.${m === 'otc' ? 'TWO' : 'TW'}?interval=1d&range=2y&includePrePost=false&events=div%2Csplit`;
  const OFF = {
    tse: { list: 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', ahead: 'https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL' },
    otc: { list: 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', ahead: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost' },
  };
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = d => `${+d.slice(5, 7)}/${+d.slice(8)}`, when = m => (m === 'otc' ? '櫃買中心通常當天下午 4 點多公布，有時會更晚' : '證交所通常隔天早上 5 點半左右才公布');
  // 60 分鐘另外當參考顯示，正式卡片上不重複寫待核
  const no60 = s => s.replace(/，60 分鐘(資料待核|尚無可信紀錄)/, '');
  // 分鐘線只供參考：Yahoo 約慢 20 分鐘。讀不到就說讀不到，不影響日線。假資料頁改由 demo.js 提供
  const YM = (c, m, i, r) => `https://query1.finance.yahoo.com/v8/finance/chart/${c}.${m === 'otc' ? 'TWO' : 'TW'}?interval=${i}&range=${r}&includePrePost=false`;
  const minute = (c, m, d1) => Promise.all([['h1', '60m', '6mo'], ['m15', '15m', '1mo']].map(([tf, i, r]) => get(YM(c, m, i, r)).then(j => [tf, TINTRA.fromYahoo(j, tf, d1, Date.now())]).catch(() => [tf, { fail: true }]))).then(Object.fromEntries);
  const MINUTE = typeof TMINUTE === 'function' ? TMINUTE : minute;
  let view = null, cur = null, round = 0, items = [];

  // 代號：四碼股票或 00 開頭的 ETF。看不懂的不猜，回報是哪幾個
  function parse(text) {
    const all = [...new Set(String(text).toUpperCase().split(/[^0-9A-Z]+/).filter(Boolean))], ok = all.filter(x => /^([1-9]\d{3}|00\d{2,4}[A-Z]?)$/.test(x));
    return { ok: ok.slice(0, MAX), bad: all.filter(x => !ok.includes(x)), over: ok.length > MAX };
  }
  // 假資料頁不碰裝置上存的代號
  const DEMO = typeof TDEMO === 'object' ? TDEMO : null;
  const saved = () => { if (DEMO) return DEMO.CODES; try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch (e) { return []; } };
  const save = v => { if (DEMO) return; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* 無痕視窗存不了，不影響這次看 */ } };

  async function get(url) {
    let last;
    for (let k = 0; k < 2; k++) {
      try {
        const r = await fetch(`${WORKER}/?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(45000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { last = e; }
    }
    throw last;
  }

  async function load(codes) {
    const me = ++round, live = () => me === round, once = {}, off = (m, k) => (once[m + k] = once[m + k] || get(OFF[m][k]));
    items = codes.map(code => ({ code, st: 'load' })); cur = null; view = null;
    $('main').classList.add('hide'); $('more').classList.add('hide'); rows(); $('say').textContent = '讀取公開行情中…';
    const one = async it => {
      try {
        // 先查上市清單，沒有才查上櫃（上櫃那份很大，不需要就不抓）
        let mkt = 'tse', list = await off('tse', 'list');
        if (!TLIVE.official(list, it.code, 'tse')) { mkt = 'otc'; list = await off('otc', 'list'); if (!TLIVE.official(list, it.code, 'otc')) { it.st = 'none'; return; } }
        const [yahoo, rowsAhead] = await Promise.all([get(Y(it.code, mkt)), off(mkt, 'ahead').catch(() => null)]), ahead = TLIVE.readAhead(rowsAhead), now = Date.now();
        const r = TLIVE.assemble({ yahoo, list, ahead, code: it.code, mkt, data: TDATA, now });
        Object.assign(it, { st: 'ok', mkt, r, ahead: !!ahead, c: TCARD.build(r.inp, now), d: r.draft && TCARD.build(r.draft, now) });
        // 日線先顯示，分鐘線到了再補上去
        if (live()) { rows(); if (!cur && it === items.find(x => x.st === 'ok')) show(it.code); }
        const bad = { h1: { fail: true }, m15: { fail: true } }, raw = await MINUTE(it.code, mkt, r.inp.d1).catch(() => bad);
        try { it.i = TINTRA.look(it.c, r.inp, raw, Date.now()); } catch (e) { it.i = TINTRA.look(it.c, r.inp, bad, now); }
        if (live() && cur === it.code) show(it.code);
      } catch (e) { it.st = 'fail'; }
      finally { if (live()) { rows(); if (!cur && it.st === 'ok' && it === items.find(x => x.st === 'ok')) show(it.code); } }
    };
    const q = [...items]; await Promise.all([0, 1, 2].map(async () => { while (q.length && live()) await one(q.shift()); }));
    if (!live()) return;
    const n = s => items.filter(x => x.st === s).length, t = new Date(Date.now() + 288e5).toISOString();
    const old = [...new Set(items.filter(x => x.st === 'ok' && x.r.wait && !x.c.pending).map(x => `${md(x.r.day)} 收盤的結果，${md(x.r.wait.day)} 的官方資料還沒公布`))];
    $('say').innerHTML = `${old.length ? `<b style="color:#fcd34d">現在看到的是 ${old.map(esc).join('；')}。</b><br>` : ''}${n('ok') ? `讀取時間 ${+t.slice(5, 7)}/${+t.slice(8, 10)} ${t.slice(11, 16)}。` : ''}${n('fail') ? `${n('fail')} 檔這次讀不到，沒有用舊資料代替。` : ''}代號只存在這台裝置。<br><button type="button" class="again" id="again">重新讀取</button>`;
    $('again').onclick = () => load(codes);
  }

  function rows() {
    $('rows').innerHTML = items.map(it => {
      const nm = `<span><b>${esc(it.r ? it.r.name : it.code)}</b><small>${it.r ? esc(it.code) : '&nbsp;'}</small></span>`;
      if (it.st !== 'ok') return `<div class="titem" style="cursor:default">${nm}<span class="st c-wait">${{ load: '讀取中…', none: '找不到這個代號', fail: '<i></i>讀不到資料' }[it.st]}</span><span></span></div>`;
      const c = it.c, w = it.r.wait, d = !c.pending && it.d && !it.d.pending ? it.d : null, p = l => (l && !l.miss ? l.price : '－');
      return `<button type="button" class="titem" data-code="${esc(it.code)}" aria-pressed="${it.code === cur}">${nm}<span class="st c-${c.chips.d1[1]}"><i></i>${esc(c.chips.d1[0])}<small>${c.pending ? esc(no60(c.headline)) : `轉好 ${p(c.good)}・轉壞 ${p(c.bad)}`}</small>${d ? `<small style="color:#fcd34d">${md(w.day)} 先試算：${esc(d.chips.d1[0])}（未確認）</small>` : ''}${it.i ? `<small>60 分鐘 <b class="w-${it.i.h1.lean}">${it.i.h1.arrow}</b> ${it.i.h1.lean === 'none' ? '資料不齊' : esc(it.i.h1.word) + '，未確認'}</small>` : ''}</span><span class="px">${c.price ? esc(c.price.text) : '－'}<small>${c.price ? esc(c.price.at) + ' 收' : '待核'}</small></span></button>`;
    }).join('');
  }

  function level(k, l) {
    if (!l) return '';
    if (l.miss) return `<div class="lv"><span class="k">${k}</span><span class="v miss">${esc(l.text)}</span></div>`;
    return `<div class="lv"><span class="k">${k}要看</span><span class="v"><em>${esc(l.label)}收盤</em>${esc(l.reach)}</span><span class="m">${l.far ? '距離較遠。' : ''}${esc(l.mean)}。${l.note ? `<b>${esc(l.note)}</b>` : ''}</span></div>`;
  }

  // 盤中參考：日線是正式判斷，60 分鐘只供參考，兩排外觀要一眼分得出來
  const line = (name, note, w) => `<div class="tf${w.tag ? ' ref' : ''}"><span class="n">${name}<small>${note}</small></span><span class="a w-${w.lean}" aria-hidden="true">${w.arrow}</span><span class="t"><b>${esc(w.word)}</b>${w.tag ? `<small class="nc">${esc(w.tag)}</small>` : ''}${w.at ? `<small>${esc(w.at)}</small>` : ''}${w.since ? `<small>${esc(w.since)}</small>` : ''}</span></div>`;
  const intra = (i, c) => `<div class="tfs">${line('日線', '正式判斷', { ...i.d1, at: c.pending || !c.price ? '' : `${c.price.at} 收 ${c.price.text} 元` })}${line('60 分鐘', '只供參考', i.h1)}</div>
      <div class="sum"><p><span>合起來看</span>${esc(i.sum)}</p><p><span>要不要動作</span><b>${esc(i.act)}</b></p>${i.hit.map(x => `<p class="hit">${esc(x)}</p>`).join('')}</div>`;

  function show(code) {
    const it = items.find(x => x.code === code && x.st === 'ok'); if (!it) return;
    cur = code; const c = view = it.c, r = it.r; rows(); $('main').classList.remove('hide'); $('more').classList.remove('hide');
    const chip = (n, [t, tone]) => `<span class="c-${tone}"><i></i>${n}　<b>${esc(t)}</b></span>`, tone = c.chips.d1[1], w = r.wait && !c.pending ? r.wait : null, t = w && it.d && !it.d.pending ? it.d : null, facts = c.facts.filter(f => !/^60 分鐘資料也?待核。$/.test(f));
    const src = [`最近一天（${md(r.day)}）用${it.mkt === 'otc' ? '櫃買中心' : '證交所'}公布的收盤${r.noTradeDay ? '，那天沒有成交' : r.match === true ? '，跟 Yahoo 相同' : r.match === false ? '，跟 Yahoo 不同，以官方為準' : ''}。`,
      r.late.length && `${r.late.map(md).join('、')} 有除權息或減資，還沒有官方參考價，所以先待核。`, r.jumps.length && `${r.jumps.map(md).join('、')} 的收盤一天差超過一成，又查不到除權息，資料可能有誤，所以待核。`, !it.ahead && '官方除權息預告這次讀不到，不能確定最近有沒有除權息，所以待核。'].filter(Boolean);
    $('card').className = 'box' + (c.risk ? ' t-risk' : tone === 'wait' ? ' t-wait' : '');
    $('card').innerHTML = `<p class="lab"><b style="color:var(--text);font-size:18px">${esc(r.name)}</b>　${esc(code)}</p>${it.i ? '' : `<div class="chips" style="margin-top:6px">${chip('日線', c.chips.d1)}${chip('60 分鐘', ['讀取中…', 'flat'])}</div>`}
      <div class="head">${esc(no60(c.headline))}</div>
      ${it.i ? intra(it.i, c) : ''}
      ${w ? `<div class="fake" style="margin:0 0 14px"><b>這是 ${md(r.day)} 收盤的結果，還沒算進 ${md(w.day)}。</b>${when(it.mkt)}，之後按「重新讀取」就會更新。${t ? `<br>先用 Yahoo 的 ${md(w.day)} 收盤 ${w.c} 元試算：<b>${t.chips.d1[0] === c.chips.d1[0] ? `還是「${esc(c.chips.d1[0])}」，沒有變` : `會變成「${esc(t.chips.d1[0])}」`}</b>。還沒跟官方核對，不算確認。` : ''}</div>` : ''}
      ${level('轉好', c.good)}
      ${c.price ? `<div class="lv now"><span class="k">最近收盤</span><span class="v">${esc(c.price.text)} 元</span><span class="m">${esc(c.price.note)}</span></div>` : ''}
      ${level('轉壞', c.bad)}
      ${facts.length ? `<div class="facts">${facts.map(f => `<p>${esc(f)}</p>`).join('')}</div>` : ''}
      <div class="time">${esc(no60(c.time).replace('今天的日線等更新', w ? `${md(w.day)} 的日線等官方公布` : '今天的日線等更新'))}</div>
      <div class="src">${src.map(x => `<p>${esc(x)}</p>`).join('')}</div>
      <p class="disc">⚠️ 僅供參考。價位是判讀條件，不代表一定成交，也不是買賣指示。</p>`;
    const ul = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`, m = c.more, st = a => ul(a.length ? a.map(e => `${e.at}　${e.text}${e.late ? `（${e.late}）` : ''}`) : ['這段期間沒有變化']);
    $('cols').innerHTML = `${it.i ? `<div class="wide"><h3>15 分鐘，只提醒你留意</h3><div class="tfs">${line('15 分鐘', '只供參考', it.i.m15)}</div><p class="lab">15 分鐘變得最快，不影響上面的任何結論。</p>${it.i.own.length ? `<h3>60 分鐘自己的價位，還沒確認，可能會變</h3>${ul(it.i.own)}` : ''}</div>` : ''}<div><h3>日線的依據</h3>${ul(m.basis.d1)}${m.far.length ? `<h3>距離較遠的關卡</h3>${ul(m.far)}` : ''}</div><div><h3>日線最近的變化</h3>${st(m.story)}</div>`;
    draw();
  }

  // 日線收盤走勢：藍線是日線收盤，白點是最近一根收完的 60 分鐘收盤，虛線是本次條件
  function draw() {
    const c = view, d = c.raw.d, all = d.bars.map((b, i) => ({ v: b.c / 1e8, t: d.seq[i].end })), part = d.ref && !d.stale && !d.ref.stale ? d.ref.bars.map((b, i) => ({ v: b.c / 1e8, t: d.ref.seq[i].end })) : [],
      room = Math.max(20, 75 - part.length), old = all.slice(-room), hole = part.length ? 3 : 0, pts = old.concat(part.slice(-75)), m = old.length, n = pts.length + hole, gap = d.sn.code === 'pending';
    if (!old.length) { $('chart').innerHTML = '<h2>日線收盤走勢</h2><div class="nodata"><b>日線待核</b>沒有可信的日線資料，所以不畫圖，也不用 60 分鐘代替。</div>'; return; }
    const px = c.price && c.price.tf === 'h1' && !gap ? c.price.value : null;
    const lines = [['轉好', c.good], ['轉壞', c.bad]].filter(([, l]) => l && !l.miss).map(([k, l]) => ({ k, v: l.price, tf: l.label }));
    const key = [`<span><i style="border-top:2px solid #60a5fa"></i>日線收盤${gap && d.stale ? '（換算前）' : gap && d.tail ? '（已換算）' : ''}</span>`, part.length && '<span><i style="border-top:2px solid #c4b5fd"></i>缺口後，僅供參考</span>', px != null && `<span><i class="dot"></i>${esc(c.price.at)}，60 分鐘收 ${esc(c.price.text)}</span>`, lines.length && '<span><i style="border-top:2px dashed #cbd5e1"></i>本次條件</span>'].filter(Boolean).join('');
    $('chart').innerHTML = `<h2>日線收盤走勢（${part.length ? '缺口前後分開畫' : `最近 ${pts.length} 個交易日`}）</h2><div class="key">${key}</div><svg role="img" aria-label="日線收盤走勢和本次的兩個條件"></svg><div class="tip"></div>`;
    const svg = $('chart').querySelector('svg'), tip = $('chart').querySelector('.tip'), W = svg.clientWidth, H = svg.clientHeight, L = 6, R = 48, T = 24, B = 26;
    const vs = pts.map(p => p.v).concat(lines.map(l => l.v), px == null ? [] : [px]), min = Math.min(...vs), max = Math.max(...vs), flat = Math.max(0, max * 0.02 - (max - min)) / 2;   // 價格幾乎不動時，縱軸至少留 2%
    const lo = min - flat, hi = max + flat, pad = (hi - lo) * 0.06, last = d.last ? d.last.end : 0;
    const at = i => i + (i >= m ? hole : 0), X = i => L + (W - L - R) * i / (n + 1), Y = v => T + (H - T - B) * (hi + pad - v) / (hi - lo + 2 * pad), md = t => { const x = new Date(t + 288e5); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`; };
    const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find(s => (hi - lo) / s <= 6) || 1000, grid = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) grid.push(v);
    let s = grid.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#1e2d4a"/><text x="${W - R + 8}" y="${Y(v) + 4}" fill="#94a3b8" font-size="12">${+v.toFixed(2)}</text>`).join('');
    [...new Set(part.length ? [0, m - 1, pts.length - 1].filter(i => i !== m - 1 || X(at(pts.length - 1)) - X(m - 1) > 50) : [0, Math.floor(n / 3), Math.floor(2 * n / 3), n - 1])].forEach((i, k) => { s += `<text x="${X(at(i))}" y="${H - 6}" fill="#94a3b8" font-size="12" text-anchor="${k ? 'middle' : 'start'}">${md(pts[i].t)}</text>`; });
    [[old, 0, '#60a5fa'], [pts.slice(m), m, '#c4b5fd']].forEach(([a, k, color]) => { if (a.length) s += `<polyline points="${a.map((p, i) => X(at(i + k)) + ',' + Y(p.v)).join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`; });
    if (part.length) s += `<rect x="${X(m - 1) + 2}" y="${T}" width="${X(m + hole) - X(m - 1) - 4}" height="${H - T - B}" fill="#f59e0b" opacity=".18"/>`;
    lines.forEach(l => { const y = Y(l.v), up = l.k === '轉好'; s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${up ? '#14b8a6' : '#e09a3a'}" stroke-width="2" stroke-dasharray="6 5"/><text x="${L + 2}" y="${up ? y - 7 : y + 17}" fill="#e2e8f0" font-size="13" font-weight="700" stroke="#111827" stroke-width="4" paint-order="stroke">${l.k} ${l.v}（${l.tf}收盤）</text>`; });
    if (px != null) s += `<circle cx="${X(n)}" cy="${Y(px)}" r="5" fill="#fff" stroke="#111827" stroke-width="2"/>`;
    if (gap) s += `<text x="${part.length ? X(m - 1) : X(n - 1)}" y="${T - 8}" text-anchor="${part.length ? 'middle' : 'end'}" fill="#fcd34d" font-size="13">${last ? md(last) + ' 之後待核' + (part.length ? '' : '，先不畫') : '日線待核'}</text>`;
    s += `<line class="x" y1="${T}" y2="${H - B}" stroke="#94a3b8" visibility="hidden"/>`;
    svg.innerHTML = s;
    const cross = svg.querySelector('.x');
    svg.onpointermove = e => {
      const r = svg.getBoundingClientRect(), j = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - L) / (W - L - R) * (n + 1)))), i = j < m ? j : Math.max(m, j - hole), p = pts[i] || pts[m - 1];
      cross.setAttribute('x1', X(at(i))); cross.setAttribute('x2', X(at(i))); cross.setAttribute('visibility', 'visible');
      tip.style.display = 'block'; tip.textContent = `${md(p.t)} 收盤 ${Math.round(p.v * 100) / 100}`;
      tip.style.top = '44px'; tip.style.left = Math.min(Math.max(0, X(at(i)) - 50), W - 120) + 18 + 'px';
    };
    svg.onpointerleave = () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); };
  }


  $('rows').onclick = e => { const b = e.target.closest('button[data-code]'); if (b) { show(b.dataset.code); $('main').scrollIntoView({ block: 'start' }); } };
  $('form').onsubmit = e => {
    e.preventDefault();
    const { ok, bad, over } = parse($('codes').value);
    if (!ok.length || bad.length || over) { $('say').textContent = over ? `一次最多 ${MAX} 檔。` : bad.length ? `看不懂：${bad.join('、')}。請輸入股票代號，例如 2330。` : '請輸入股票代號，例如 2330。'; return; }
    save(ok); $('codes').blur(); load(ok);
  };
  const init = parse(saved().join(' ')).ok; if (init.length) { $('codes').value = init.join(' '); load(init); }
  let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if (view) draw(); } });
}
