// 測試網頁（假資料）。重點是送出的方式：一個動作一個編號，沒有得到明確答案之前，重試都用同一個編號，重新整理也不會換
export const PAGE = `<!DOCTYPE html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>D1 隔離原型（假資料）</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:16px;color:#1b2430;background:#f6f7f9}h1{font-size:20px}.row{background:#fff;border:1px solid #d9dee5;border-radius:8px;padding:12px;margin:8px 0;display:flex;justify-content:space-between;align-items:center;gap:12px}button{font:inherit;min-height:44px;padding:8px 14px;border:1px solid #8a96a3;border-radius:8px;background:#fff}button:disabled{opacity:.5}#msg{padding:12px;border-radius:8px;background:#e8edf3;min-height:24px}#msg.bad{background:#fdecc8}#msg.ok{background:#d9f2df}small{color:#5a6572}</style>
<h1>D1 隔離原型（假資料）</h1><p id="msg" role="status">讀取中</p><div id="list"></div><p><button id="again" hidden>再試一次（同一個動作）</button> <button id="reload">重新整理內容</button></p><small id="ver"></small>
<script>
const $ = id => document.getElementById(id), KEY = 'd1p-pending'; let cur = null, busy = false;
const say = (t, c) => { $('msg').textContent = t; $('msg').className = c || ''; };
const pend = () => JSON.parse(sessionStorage.getItem(KEY) || 'null');
function draw() {
  const L = cur && cur.data.swing ? cur.data.swing.positions : null, wait = !!pend();
  $('list').textContent = ''; $('again').hidden = !wait; $('again').disabled = busy;
  $('ver').textContent = cur ? '版本 ' + cur.rev + (cur.mode === 'live' ? '' : '（停用中）') + (cur.quiet ? '（資料復原過，暫停買賣提醒，等對帳）' : '') : '';
  for (const p of L || []) { const d = document.createElement('div'), t = document.createElement('span'), b = document.createElement('button');
    d.className = 'row'; t.textContent = p.name + ' ' + p.code + '，' + p.shares + ' 股'; b.textContent = '已賣'; b.disabled = busy || wait || cur.mode !== 'live';
    b.onclick = () => go({ kind: 'sell', op: 'web-' + crypto.randomUUID(), head: cur.head, req: { id: p.id, price: p.last, date: '2026-12-22' } }); d.append(t, b); $('list').append(d); }
}
async function read() { try { const r = await fetch('state'), j = await r.json(); if (!r.ok) throw new Error(j.error); cur = j; return true; } catch (e) { cur = null; say('現在讀不到持倉，不是沒有持倉。請稍後再試', 'bad'); return false; } finally { draw(); } }
async function go(a) {
  if (busy) return; busy = true; sessionStorage.setItem(KEY, JSON.stringify(a)); draw(); say('存檔中');
  let r, j; try { r = await fetch('do', { method: 'POST', headers: window.FAULT ? { 'x-fault': window.FAULT } : {}, body: JSON.stringify(a) }); j = await r.json(); } catch (e) { r = null; }
  busy = false;
  const unsure = !r || r.status >= 500;
  if (!unsure) sessionStorage.removeItem(KEY);
  const ok = await read();
  if (unsure) say(j && j.did ? j.error + '。請稍後按「再試一次」確認' : '不確定有沒有存進去。請按「再試一次」，不會重複做', 'bad');
  else if (ok) say(r.ok ? (j.again ? j.note : '存好了') : j.error, r.ok && (!j.again || j.still === 'yes') ? 'ok' : 'bad');
}
$('again').onclick = () => go(pend()); $('reload').onclick = async () => { if (await read()) say(pend() ? '上一個動作還不確定有沒有存進去。請按「再試一次」' : '這是現在的內容', pend() ? 'bad' : ''); };
$('reload').click();
</script></html>`;
