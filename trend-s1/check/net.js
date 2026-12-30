/*
 * 這個執行環境除了本機迴路，還看得到哪些網卡。先問 Node；有些環境不准 Node 查（uv_interface_addresses 錯誤），
 * 就改讀核心自己列的 /proc/net/dev，那是同一個網路空間的實際清單，不是模擬。兩個都讀不到就回 null，代表不能證明有隔離
 */
'use strict';
module.exports = () => {
  try { return { how: 'os.networkInterfaces', nets: Object.keys(require('os').networkInterfaces()).filter(x => x !== 'lo') }; } catch (e) { /* 換下一個方法 */ }
  try { return { how: '/proc/net/dev', nets: require('fs').readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2).map(l => l.split(':')[0].trim()).filter(x => x && x !== 'lo') }; } catch (e) { return { how: '查不到', nets: null }; }
};
