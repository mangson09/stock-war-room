// 戰情室資料代理（Cloudflare Worker，免費方案即可）
// ------------------------------------------------------------
// 用途：瀏覽器不能直接讀取 Yahoo 和證交所的資料（對方沒有開放跨網站讀取，也就是 CORS），
// 所以由這支小程式在 Cloudflare 的伺服器上代抓，再加上「允許讀取」的標頭回傳給戰情室網頁。
// 安全：只允許轉抓下面清單裡的網站，不會變成任何人都能濫用的公開代理。

const ALLOWED_HOSTS = [
  'query1.finance.yahoo.com',   // K 線（15 分、1 小時、日線）
  'query2.finance.yahoo.com',
  'mis.twse.com.tw',            // 證交所基本市況報導（即時成交價）
  'openapi.twse.com.tw',        // 證交所 OpenAPI（優質候選：每日成交資訊）
  'www.tpex.org.tw',            // 櫃買中心 OpenAPI（優質候選：每日成交資訊）
  'tw.stock.yahoo.com',         // Yahoo 股市上櫃成交金額排行（櫃買 OpenAPI 連不上時的備援）
];

export default {
  async fetch(request) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const target = new URL(request.url).searchParams.get('url');
    if (!target) return new Response('戰情室代理運作中 ✅', { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });

    let u;
    try { u = new URL(target); } catch (e) { return new Response('網址格式錯誤', { status: 400, headers: cors }); }
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname)) {
      return new Response('不允許的網站', { status: 403, headers: cors });
    }

    const isLive = u.hostname === 'mis.twse.com.tw';
    const isDaily = ['openapi.twse.com.tw', 'www.tpex.org.tw', 'tw.stock.yahoo.com'].includes(u.hostname);
    let upstream;
    try {
      upstream = await fetch(u.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'application/json,text/html,text/plain,*/*',
          ...(isLive ? { 'Referer': 'https://mis.twse.com.tw/stock/index.jsp' } : {}),
        },
        // 即時價快取 5 秒、K 線快取 60 秒、每日成交資料快取 10 分鐘，減少重複抓取
        cf: { cacheTtl: isLive ? 5 : isDaily ? 600 : 60, cacheEverything: true },
      });
    } catch (e) {
      // 對方網站連不上時，也要帶著允許標頭回覆，網頁才看得到錯誤原因
      return new Response('上游網站連線失敗：' + e.message, { status: 502, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
    }

    const body = await upstream.arrayBuffer();
    return new Response(body, {
      status: upstream.status,
      headers: {
        ...cors,
        'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${isLive ? 5 : 60}`,
      },
    });
  },
};
