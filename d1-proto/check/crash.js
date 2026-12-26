// 真的把資料庫的程序砍掉（SIGKILL），再從硬碟上同一個資料庫重開。看有沒有寫到一半的東西
import { lab, fill, id, sound, inbox, T0, MIN, scan, row, P, D } from './lab.js';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'd1p-')); let ok = 0, bad = 0; const is = (w, a, b = true) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.log(`✗ ${w}：${JSON.stringify(a)}，應該是 ${JSON.stringify(b)}`); } };
const kids = () => readdirSync('/proc').filter(p => /^\d+$/.test(p)).filter(p => { try { return readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' ')[1] === String(process.pid) && readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('workerd'); } catch (e) { return false; } }).map(Number);
let L = await lab({ dir }); await fill(L); const sure = new Set(), asked = new Map(); let cut = 0;
for (let round = 0; round < 8; round++) {
  let live = true; const jobs = Array.from({ length: 6 }, async (_, k) => {
    while (live) { const w = k % 2 ? L.A : L.B, op = id('web'), code = String(10000 + asked.size); try { const s = await w('state'), body = { kind: 'buy', op, head: s.head, now: T0, req: { code, price: 10, shares: 1, date: D } }; asked.set(op, body); const r = await w('do', body); if (r.s === 200) sure.add(op); } catch (e) { cut++; return; } }
  });
  await new Promise(r => setTimeout(r, 250 + round * 37)); const K = kids(); if (!K.length) throw new Error('找不到 workerd'); for (const p of K) process.kill(p, 'SIGKILL');
  await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, 1500))]); live = false; await L.end().catch(() => {});
  L = await lab({ dir }); is(`第 ${round + 1} 次重開：規則都成立`, await sound(L), []);
  const s = await L.A('state'), have = new Set(s.data.swing.positions.map(p => p.id)); is('回過「存好了」的一筆都沒少', [...sure].filter(o => !have.has('p-' + o)), []);
  const O = new Set((await L.db.prepare('SELECT op FROM ops').all()).results.map(x => x.op)); is('動作紀錄和持倉一對一', [...asked.keys()].filter(o => O.has(o) !== have.has('p-' + o)), []);
}
// 送出到一半被砍：重開後不重送買賣
let s = await L.A('state'); await L.A('do', scan(s, s.data.swing.positions.map((p, i) => row(p, i ? {} : { last: 80, stop: 90 }))));
const slow = L.A('sweep', { now: T0 }, '', { gate: 'accepted' }).catch(() => {}); await L.hold('accepted'); is('砍之前：平台已經收下、還沒寫回', (await inbox(L)).length, 1); for (const p of kids()) process.kill(p, 'SIGKILL'); await Promise.race([slow, new Promise(r => setTimeout(r, 1000))]); await L.end().catch(() => {});
L = await lab({ dir }); await L.A('sweep', { now: T0 + MIN }); is('重開後先不動', (await inbox(L)).length, 1); for (let k = 4; k < 60; k += 4) await L.A('sweep', { now: T0 + k * MIN });
const I = await inbox(L); is('買賣只有砍掉前那一則，之後只補一則核對', [I.length, I.filter(x => /賣|買/.test(x.text)).length, /請先核對/.test(I.at(-1).text)], [2, 1, true]);
await L.end(); rmSync(dir, { recursive: true }); console.log(`通過 ${ok}，失敗 ${bad}（砍了 9 次，存好 ${sure.size} 筆，要求被切斷 ${cut} 次）`); process.exit(bad ? 1 : 0);
