// Cloudflare Worker: CricketData.org proxy for the GitHub Pages site.
// The API key lives ONLY in the Worker secret CRICKETDATA_API_KEY
// (`npx wrangler secret put CRICKETDATA_API_KEY`). It is never sent to the browser.
// Requests are accepted only from ALLOWED_ORIGINS (comma-separated).
const UPSTREAM = 'https://api.cricapi.com/v1';
const ALLOWED = new Set(['series', 'series_info', 'series_squad', 'match_info', 'match_scorecard', 'match_squad', 'match_points', 'players', 'players_info', 'currentMatches', 'matches']);

// Cache lifetimes (seconds). CricketData asks that series_info be pulled at
// most 2-3 times a day; live scorecards/points should stay fresh.
const TTL = { series: 86400, series_info: 28800, series_squad: 21600, match_squad: 21600, players: 86400, players_info: 86400, match_info: 300, match_scorecard: 120, match_points: 120, currentMatches: 120, matches: 3600 };

function cors(origin, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return { ok, headers: ok ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400', vary: 'Origin' } : { vary: 'Origin' } };
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

export default {
  async fetch(request, env, ctx, { fetchImpl = fetch, cache = globalThis.caches?.default } = {}) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const c = cors(origin, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: c.ok ? 204 : 403, headers: c.headers });
    if (request.method !== 'GET') return json({ status: 'failure', reason: 'Method not allowed' }, 405, c.headers);
    // Browsers always send Origin on cross-origin fetches; refuse everyone else
    // so the Worker can't be used as an open relay for your key's quota.
    if (!c.ok) return json({ status: 'failure', reason: 'Origin not allowed' }, 403, c.headers);

    const key = env.CRICKETDATA_API_KEY || '';
    if (url.pathname === '/api/_status') return json({ ok: true, mode: 'live', keyConfigured: !!key }, 200, c.headers);
    const m = url.pathname.match(/^\/api\/([A-Za-z_]+)$/);
    if (!m || !ALLOWED.has(m[1])) return json({ status: 'failure', reason: 'Endpoint not allowed' }, 404, c.headers);
    if (!key) return json({ status: 'failure', reason: 'CRICKETDATA_API_KEY secret is not set on the Worker' }, 503, c.headers);

    const params = new URLSearchParams(url.searchParams);
    params.delete('apikey');
    params.sort();
    const qs = params.toString();
    // Cache key has no apikey in it.
    const cacheKey = new Request(`https://cache.internal/${m[1]}?${qs}`);
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json', 'x-cache': 'HIT', ...c.headers } });
    }
    let text;
    try {
      const up = await fetchImpl(`${UPSTREAM}/${m[1]}?apikey=${encodeURIComponent(key)}${qs ? `&${qs}` : ''}`);
      text = (await up.text()).split(key).join('[redacted]');
      let body;
      try { body = JSON.parse(text); } catch { return json({ status: 'failure', reason: 'Upstream returned non-JSON' }, 502, c.headers); }
      delete body.apikey; // CricketData echoes the key in responses
      text = JSON.stringify(body);
      const ttl = TTL[m[1]] ?? Number(env.CACHE_SECONDS || 300);
      if (body.status === 'success' && cache) {
        const toCache = new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } });
        const p = cache.put(cacheKey, toCache);
        if (ctx?.waitUntil) ctx.waitUntil(p); else await p;
      }
      return new Response(text, { status: up.ok ? 200 : up.status, headers: { 'content-type': 'application/json', 'x-cache': 'MISS', ...c.headers } });
    } catch (e) {
      return json({ status: 'failure', reason: `Upstream request failed: ${String(e.message).split(key).join('[redacted]')}` }, 502, c.headers);
    }
  },
};
