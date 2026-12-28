/*
 * 30zp 的正反例，repro-30zp.js 和 test-zp.js 共用。
 * FILES：一次正常短測存下來的兩個檔，只改一處，再重新核對，該退出 0、1 還是 3。每一例：[分類, 說明, 應有的退出碼, 怎麼改, 只有新版才有的欄]
 * 　怎麼改：d 是 { s 開始, p 程序狀態, r 結束紀錄, body 中間印出來的每一行, last 驗收結果那一行, calls 逐次紀錄的文字 }；s、p、r 改成文字就照原樣寫進檔案
 * NETS：網路介面表和路由表讀到的各種樣子，該不該放行。每一例：[分類, 說明, 該放行嗎, 每一張表讀到什麼]，沒寫的表就是不存在
 */
'use strict';
const crypto = require('crypto'), sha = t => crypto.createHash('sha256').update(t).digest('hex'), J = JSON.stringify, FAR = Date.parse('2088-01-01T00:00:00Z'), OTHER = 'b2b2b2b2b2b2b2b2';
// 逐次紀錄改過以後，把筆數和指紋一起改對，看的是內容本身
const seal = d => { d.r.rows = d.calls.split('\n').length - 1; d.r.sha = sha(d.calls); }, slow = d => { let n = 0; d.calls = d.calls.split('\n').map(l => { if (!l || n >= 3) return l; const x = JSON.parse(l); if (x.t !== 'calc') return l; n++; x.off = x.on + 5100; x.ms = 5100; return J(x); }).join('\n'); seal(d); };
const p = (what, f, want, neo) => ['程序', what, want == null ? 3 : want, d => f(d.p, d), neo], s = (what, f, neo) => ['開始', what, 3, d => f(d.s, d), neo], r = (what, f) => ['結束', what, 3, d => f(d.r, d)];
const FILES = [
  ['對照', '兩個檔都沒動', 0, () => {}],
  p('刪掉 stopped', x => { delete x.stopped; }), p('stopped 寫成 0', x => { x.stopped = 0; }), p('stopped 是空的', x => { x.stopped = null; }), p('stopped 寫成文字 false', x => { x.stopped = 'false'; }), p('stopped 是 true', x => { x.stopped = true; }),
  p('刪掉 signal', x => { delete x.signal; }), p('signal 寫成 0', x => { x.signal = 0; }), p('signal 是空字串', x => { x.signal = ''; }), p('signal 是 SIGINT', x => { x.signal = 'SIGINT'; }),
  p('刪掉 code', x => { delete x.code; }), p('code 寫成文字 0', x => { x.code = '0'; }), p('code 是空的', x => { x.code = null; }),
  p('多一個無關的欄', x => { x.more = 1; }), p('另外帶 calls，旁邊的逐次檔只留前 50 字', (x, d) => { x.calls = d.calls; d.calls = d.calls.slice(0, 50); }), p('另外帶 calls，旁邊的逐次檔是空的', (x, d) => { x.calls = d.calls; d.calls = ''; }),
  p('另外帶 text，中間印出來的少一行', (x, d) => { x.text = [...d.body, `結束紀錄　${J(d.r)}`, ''].join('\n'); d.body.splice(1, 1); }), p('另外帶 id，開始寫別次的編號', (x, d) => { x.id = d.s.id; d.s.id = OTHER; }), p('另外帶 minutes，開始寫 480 分鐘', (x, d) => { x.minutes = d.s.minutes; d.s.minutes = 480; }), p('另外帶 start', (x, d) => { x.start = d.s; }),
  p('刪掉外面量的時間', x => { delete x.outer; }), p('外面量的時間是空的', x => { x.outer = null; }), p('外面量的時間多一欄', x => { x.outer.c = [1, 1]; }), p('外面量的時間多一個數字', x => { x.outer.a.push(1); }), p('外面量的時間寫成文字', x => { x.outer.b[1] = String(x.outer.b[1]); }),
  p('同一欄寫兩次，前面是收到中止', (x, d) => { d.p = J(x).replace('"stopped":false', '"stopped":true,"stopped":false'); }), p('整筆換成空的', (x, d) => { d.p = 'null'; }), p('整筆換成陣列', (x, d) => { d.p = '[]'; }), p('整筆讀不出來', (x, d) => { d.p = '{'; }),
  p('編號是別次的', x => { x.id = OTHER; }, 3, true), p('跑完的斷網檢查不見', x => { delete x.net; }, 3, true), p('跑完的斷網檢查是空的', x => { x.net = null; }, 3, true), p('跑完時多了 eth0', x => { x.net.dev.push('eth0'); }, 3, true), p('跑完時多了一個空通道，跟開始不同', x => { x.net.dev.push('tunl0'); }, 3, true), p('跑完的斷網檢查寫的時間在離開以前', (x, d) => { x.net.at = d.r.began; }, 3, true), p('跑完的斷網檢查寫的時間在最後面', x => { x.net.at = FAR; }, 3, true), p('跑完的斷網檢查是別次的', x => { x.net.id = OTHER; }, 3, true),
  s('刪掉 net', x => { delete x.net; }), s('net 改成「仍有外網」', x => { x.net = '仍有外網'; }), s('時間改到 2088 年', x => { x.at = new Date(FAR).toISOString(); }), s('時間差 1 毫秒', x => { x.at = new Date(Date.parse(x.at) - 1).toISOString(); }), s('刪掉時間', x => { delete x.at; }), s('時間格式不對', x => { x.at = '2026/12/28'; }),
  s('編號是別次的', x => { x.id = OTHER; }), s('編號包成陣列', x => { x.id = [x.id]; }), s('分鐘數寫 480', x => { x.minutes = 480; }), s('分鐘數寫成文字', x => { x.minutes = String(x.minutes); }), s('多一欄', x => { x.more = 1; }), s('處理器數目寫成文字', x => { x.cpus = String(x.cpus); }), s('同一欄寫兩次，前面是仍有外網', (x, d) => { d.s = J(x).replace('"net":', '"net":"仍有外網","net":'); }),
  s('介面多了 eth0', x => { x.net.dev.push('eth0'); }, true), s('介面沒有 lo', x => { x.net.dev = []; }, true), s('第四版寫「有外部路由」', x => { x.net.v4 = '有外部路由'; }, true), s('第四版寫「沒有啟用」', x => { x.net.v4 = '沒有啟用'; }, true), s('第六版寫「讀不到」', x => { x.net.v6 = '讀不到'; }, true), s('刪掉第六版', x => { delete x.net.v6; }, true), s('斷網檢查是別次的', x => { x.net.id = OTHER; }, true), s('斷網檢查寫的時間在開跑以後', (x, d) => { x.net.at = d.r.ended; }, true), s('斷網檢查多一欄', x => { x.net.more = '仍有外網'; }, true),
  r('寫通過，原因卻寫「失敗」', x => { x.why = '失敗'; }), r('寫通過，原因是空的（null）', x => { x.why = null; }), r('結論寫成看不懂的字', x => { x.state = 'ok'; }), r('刪掉 stopped', x => { delete x.stopped; }), r('stopped 寫成 0', x => { x.stopped = 0; }), r('退出碼寫成文字 0', x => { x.code = '0'; }), r('時間裡多一欄', x => { x.ran.more = 1; }), r('同一欄寫兩次，前面是未完成', (x, d) => { d.r = J(x).replace('"state":"pass"', '"state":"incomplete","state":"pass"'); }),
  r('開始得比逐次紀錄晚', x => { x.began += 5000; }), r('結束得比逐次紀錄早', x => { x.ended = x.began + Math.ceil(x.ran.wall); x.began -= 1; x.ended -= 1; }), r('時間改到 2088 年', x => { x.ended += FAR - x.began; x.began = FAR; }), r('指紋不對', x => { x.sha = 'f'.repeat(64); }),
  ['雙檔', '刪掉唯一的驗收結果', 3, d => { d.last = null; }], ['雙檔', '逐次檔少一筆', 3, d => { d.calls = d.calls.split('\n').slice(1).join('\n'); }], ['雙檔', '逐次檔是空的', 3, d => { d.calls = ''; }], ['雙檔', '逐次檔多一個空物件', 3, d => { d.calls += '{}\n'; }],
  ['雙檔', '配到另一次執行的逐次檔', 3, (d, twin) => { d.calls = twin.calls; }], ['雙檔', '逐次檔有一筆同一欄寫兩次，指紋一起改對', 3, d => { d.calls = d.calls.replace('"burst":false', '"burst":true,"burst":false'); seal(d); }],
  ['失敗', '連續三次超過 5 秒', 1, slow], ['失敗', '連續三次超過 5 秒，程序狀態又刪掉 stopped', 1, d => { slow(d); delete d.p.stopped; }], ['失敗', '連續三次超過 5 秒，開始又寫仍有外網', 1, d => { slow(d); d.s.net = '仍有外網'; }], ['失敗', '連續三次超過 5 秒，又刪掉驗收結果', 1, d => { slow(d); d.last = null; }], ['失敗', '連續三次超過 5 秒，程序狀態又讀不出來', 1, d => { slow(d); d.p = '{'; }],
];
const TAGS = ['開始　', '程序狀態　', '結束紀錄　'];
// 拆開、改一處、照原來的順序組回去。回傳 { file, calls }
function damage(got, c, twin) {
  const l = got.file.split('\n'), n = l.length, pick = (i, t) => JSON.parse(l[i].slice(t.length)), d = { s: pick(0, TAGS[0]), p: pick(n - 3, TAGS[1]), r: pick(n - 4, TAGS[2]), body: l.slice(1, n - 4), last: l[n - 2], calls: got.calls }; c[3](d, twin);
  const put = (t, x) => `${t}${typeof x === 'string' ? x : J(x)}`; return { file: [put(TAGS[0], d.s), ...d.body, put(TAGS[2], d.r), put(TAGS[1], d.p), ...(d.last == null ? [] : [d.last]), ''].join('\n'), calls: d.calls };
}

const H = 'Inter-|   Receive                                                |  Transmit\n face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n', dev = (...l) => ({ text: H + l.map(x => `${x.padStart(6)}: ${Array(16).fill(0).join('    ')}\n`).join('') });
const T4 = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT                                                       \n', r4 = (...l) => ({ text: T4 + l.map(x => `${x}\t00000000\t010200C0\t0003\t0\t0\t0\t00000000\t0\t0\t0          \n`).join('') }), z = '0'.repeat(32), r6 = (...l) => ({ text: l.map(x => `${z} 00 ${z} 00 ${z} ffffffff 00000001 00000000 00200200 ${x.padStart(8)}\n`).join('') });
const gone = { err: 'ENOENT' }, deny = { err: 'EACCES' }, empty = { text: '' }, list = (...l) => ({ text: `protocol  size sockets  memory\n${l.map(x => `${x.padEnd(9)} 1240      0      -1\n`).join('')}` }), P4 = list('UDP', 'TCP'), P6 = list('UDPv6', 'TCPv6', 'UDP', 'TCP'), lo = dev('lo');
const NETS = [
  ['合法', '兩張路由表都是空的', true, { dev: lo, route: empty, ipv6_route: empty }], ['合法', '第四版只有標題，第六版是空的', true, { dev: lo, route: r4(), ipv6_route: empty }], ['合法', '兩張表都只有走 lo 的路由', true, { dev: lo, route: r4('lo'), ipv6_route: r6('lo', 'lo') }], ['合法', '有系統附的空通道，沒有路由', true, { dev: dev('lo', 'tunl0', 'sit0'), route: r4(), ipv6_route: empty }],
  ['停用', '第六版兩張表都不存在，協定清單裡也沒有第六版', true, { dev: lo, route: empty, protocols: P4 }], ['停用', '第六版的表不存在，但協定清單裡有第六版', false, { dev: lo, route: empty, protocols: P6 }], ['停用', '第六版的表不存在，協定清單讀不到', false, { dev: lo, route: empty, protocols: deny }], ['停用', '第六版的表不存在，協定清單是空的', false, { dev: lo, route: empty, protocols: empty }], ['停用', '第六版路由表不存在，位址表卻在', false, { dev: lo, route: empty, if_inet6: empty, protocols: P4 }],
  ['讀不到', '兩張路由表都讀不到', false, { dev: lo, route: deny, ipv6_route: deny, protocols: P4 }], ['讀不到', '第四版路由表不存在', false, { dev: lo, ipv6_route: empty, protocols: P4 }], ['讀不到', '第四版路由表讀取錯誤', false, { dev: lo, route: { err: 'EIO' }, ipv6_route: empty }], ['讀不到', '第六版路由表沒有權限讀', false, { dev: lo, route: empty, ipv6_route: deny, protocols: P4 }], ['讀不到', '介面表讀不到', false, { route: empty, ipv6_route: empty }],
  ['格式', '第四版只有一行沒意義的字，第六版不存在', false, { dev: lo, route: { text: 'garbage\n' }, protocols: P4 }], ['格式', '第四版標題下面是沒意義的字', false, { dev: lo, route: { text: `${T4}lo garbage\n` }, ipv6_route: empty }], ['格式', '第四版最後一行被截斷', false, { dev: lo, route: { text: r4('lo').text.slice(0, -30) }, ipv6_route: empty }], ['格式', '第六版是沒意義的字', false, { dev: lo, route: empty, ipv6_route: { text: 'garbage lo\n' } }], ['格式', '第六版最後一行被截斷', false, { dev: lo, route: empty, ipv6_route: { text: r6('lo').text.slice(0, -1) } }],
  ['格式', '介面表是空的', false, { dev: empty, route: empty, ipv6_route: empty }], ['格式', '介面表有一行看不懂', false, { dev: { text: `${lo.text}  ???\n` }, route: empty, ipv6_route: empty }], ['格式', '介面表沒有 lo', false, { dev: dev('tunl0'), route: empty, ipv6_route: empty }],
  ['外路', '有 eth0', false, { dev: dev('lo', 'eth0'), route: empty, ipv6_route: empty }], ['外路', '有 tun0（不是系統附的）', false, { dev: dev('lo', 'tun0'), route: empty, ipv6_route: empty }], ['外路', '第四版有走 eth0 的路由', false, { dev: lo, route: r4('lo', 'eth0'), ipv6_route: empty }], ['外路', '第六版有走 eth0 的路由', false, { dev: lo, route: empty, ipv6_route: r6('lo', 'eth0') }], ['外路', '空通道有路由', false, { dev: dev('lo', 'tunl0'), route: r4('tunl0'), ipv6_route: empty }],
];
const reads = x => f => x[f] || gone;
module.exports = { FILES, NETS, damage, reads };
