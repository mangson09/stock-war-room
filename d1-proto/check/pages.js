// 真的瀏覽器（Chromium），兩個分頁。只連本機
import { createRequire } from 'node:module';
import { lab, fill, inbox, adm } from './lab.js';
import { SCHEMA } from '../schema.js';
const { chromium } = createRequire(import.meta.url)('playwright');
let ok = 0, bad = 0; const is = (w, a, b = true) => { if (JSON.stringify(a) === JSON.stringify(b)) { ok++; console.log(`✓ ${ok + bad}. ${w}：${JSON.stringify(a)}`); } else { bad++; console.log(`✗ ${ok + bad}. ${w}：${JSON.stringify(a)}，應該是 ${JSON.stringify(b)}`); } };
const L = await lab({ port: 8799 }); await fill(L); const br = await chromium.launch(), errs = [], out = new Set();
console.log(`Chromium ${br.version()}，兩個分頁各用自己的瀏覽環境：甲 390×800、乙 1280×800。下面每一項後面是實際看到的值`);
const tab = async (vp = { width: 390, height: 800 }) => { const p = await (await br.newContext({ viewport: vp })).newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:8799/')) out.add(r.url()); }); await p.goto('http://127.0.0.1:8799/'); await p.waitForSelector('.row'); return p; };
const msg = async (p, re) => { await p.waitForFunction(r => new RegExp(r).test(document.getElementById('msg').textContent), re, { timeout: 5000 }).catch(() => {}); const t = await p.textContent('#msg'); console.log(`   畫面上寫：${t}`); return t; }, rows = p => p.locator('.row').count(), sold = async () => (await L.A('state')).data.swing.closed.length;
const a = await tab(), b = await tab({ width: 1280, height: 800 });
await a.locator('.row button').nth(0).click(); is('甲分頁存好', await msg(a, '存好了'), '存好了'); is('少一筆', await rows(a), 2);
is('乙分頁還是舊的 3 筆', await rows(b), 3); await b.locator('.row button').nth(1).click(); is('乙被擋，請重新看', /沒有存。資料剛剛被改過/.test(await msg(b, '沒有存'))); is('乙畫面換成現在的 2 筆', await rows(b), 2); is('只賣一次', await sold(), 1);
if (process.env.SHOT) await b.screenshot({ path: process.env.SHOT + '-blocked.png' });
await b.locator('.row button').nth(0).dblclick({ delay: 5 }).catch(() => {}); await msg(b, '存好了'); is('連按兩下只賣一次', await sold(), 2);
await a.click('#reload'); await msg(a, '這是現在的內容'); await a.evaluate(() => { window.FAULT = 'before@2'; }); await a.locator('.row button').click(); is('斷線：說不確定', /不確定有沒有存進去/.test(await msg(a, '不確定'))); is('其他按鈕先鎖住', await a.locator('.row button').isDisabled());
if (process.env.SHOT) await a.screenshot({ path: process.env.SHOT + '-unsure.png' });
await a.reload(); await a.waitForSelector('.row'); is('重新整理後還記得', /上一個動作還不確定/.test(await msg(a, '還不確定'))); await a.click('#again'); is('重試成功', await msg(a, '存好了'), '存好了'); is('總共 3 筆', await sold(), 3);
const s = await L.A('state'); await L.A('do', { kind: 'buy', op: 'web-buy-0001', head: s.head, req: { code: '9009', price: 10, shares: 5, date: '2026-12-22' } });
await a.click('#reload'); await a.waitForSelector('.row'); await a.route('**/do', async r => { await r.fetch(); await r.abort(); }); await a.locator('.row button').click(); await msg(a, '不確定'); await a.unroute('**/do'); await a.click('#again'); is('其實存好了，只是回應不見：不重複做', await msg(a, '沒有重複做'), '之前那一次已經存好了，沒有重複做'); is('總共 4 筆', await sold(), 4);
// 存好了但回應不見，接著資料庫壞掉、又復原到更早：畫面都要說實話
const buy = async (op, code) => L.A('do', { kind: 'buy', op, head: (await L.A('state')).head, req: { code, price: 10, shares: 5, date: '2026-12-22' } }), lose = async () => { await a.click('#reload'); await a.waitForSelector('.row'); await a.route('**/do', async r => { await r.fetch(); await r.abort(); }); await a.locator('.row button').click(); await msg(a, '不確定'); await a.unroute('**/do'); };
await buy('web-buy-0002', '9010'); const { s: _, ...bk } = await L.A('backup'); await lose(); is('真的賣了', await sold(), 5); await L.db.prepare('DROP TRIGGER state_nodel').run(); await a.click('#again'); is('讀不到現在：說當時有存好、現在無法核實，不說好了', /當時有存好，但現在讀不到資料，無法核實/.test(await msg(a, '無法核實')));
if (process.env.SHOT) await a.screenshot({ path: process.env.SHOT + '-cannot-verify.png' });
await L.db.prepare(SCHEMA.find(x => x.includes('state_nodel'))).run(); await adm(L, 'freeze'); is('復原', (await adm(L, 'restore', { backup: bk })).s, 200); await adm(L, 'open'); await a.reload(); await msg(a, '還不確定'); await a.click('#again'); is('復原掉了：明說現在沒有這次修改', /現在的內容沒有這次修改/.test(await msg(a, '沒有這次修改'))); is('畫面是現在的 1 筆，沒有重做', [await rows(a), await sold()], [1, 4]); is('看得到通知暫停中', /暫停買賣提醒/.test(await a.textContent('#ver')));
if (process.env.SHOT) await a.screenshot({ path: process.env.SHOT + '-gone.png' });
await a.route('**/state', r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"x"}' })); await a.click('#reload'); is('讀不到不寫成沒有持倉', /不是沒有持倉/.test(await msg(a, '讀不到')));
for (const p of [a, b]) is('沒有左右捲動', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); is('沒有程式錯誤', errs, []); is('沒有連到外面', [[...out], L.net.n, (await inbox(L)).length], [[], 0, 0]);
await br.close(); await L.end(); console.log(`通過 ${ok}，失敗 ${bad}`); process.exit(bad ? 1 : 0);
