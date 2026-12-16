#!/usr/bin/env node
// Local server: serves ./public and proxies /api/<endpoint> to CricketData.org
// (api.cricapi.com/v1), adding the API key server-side so it never reaches the
// browser. Key source, in order: CRICKETDATA_API_KEY env var, .env, config.local.json.
// Both .env and config.local.json are gitignored. The key is never logged.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const UPSTREAM = 'https://api.cricapi.com/v1';
const ALLOWED = new Set(['series', 'series_info', 'series_squad', 'match_info', 'match_scorecard', 'match_squad', 'match_points', 'players', 'players_info', 'currentMatches', 'matches']);

// Cache lifetimes (seconds). CricketData asks that series_info be pulled at
// most 2-3 times a day; live scorecards/points should stay fresh.
const TTL = { series: 86400, series_info: 28800, series_squad: 21600, match_squad: 21600, players: 86400, players_info: 86400, match_info: 300, match_scorecard: 120, match_points: 120, currentMatches: 120, matches: 3600 };

function readDotEnv() {
  try {
    const out = {};
    for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
    return out;
  } catch { return {}; }
}
function readConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'config.local.json'), 'utf8')); } catch { return {}; }
}

export function loadConfig() {
  const env = readDotEnv(), cfg = readConfig();
  const apiKey = process.env.CRICKETDATA_API_KEY || env.CRICKETDATA_API_KEY || cfg.apiKey || '';
  return {
    apiKey: /PUT-YOUR/.test(apiKey) ? '' : apiKey,
    port: Number(process.env.PORT || env.PORT || cfg.port || 8787),
    cacheSeconds: Number(cfg.cacheSeconds ?? 300),
  };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

export function createServer(config = loadConfig(), fetchImpl = fetch) {
  const cache = new Map();
  let lastInfo = null;

  async function proxy(endpoint, params, res) {
    if (!ALLOWED.has(endpoint)) return send(res, 404, { status: 'failure', reason: 'Endpoint not allowed by proxy' });
    if (!config.apiKey) return send(res, 503, { status: 'failure', reason: 'No API key configured. Set CRICKETDATA_API_KEY or create config.local.json.' });
    params.delete('apikey'); // never accept a key from the browser
    const qs = params.toString();
    const cacheKey = `${endpoint}?${qs}`;
    const hit = cache.get(cacheKey);
    if (hit && hit.until > Date.now()) return send(res, 200, hit.body, { 'x-cache': 'HIT' });

    const url = `${UPSTREAM}/${endpoint}?apikey=${encodeURIComponent(config.apiKey)}${qs ? `&${qs}` : ''}`;
    try {
      const up = await fetchImpl(url);
      let text = await up.text();
      text = text.split(config.apiKey).join('[redacted]'); // belt and braces: never echo the key
      let body;
      try { body = JSON.parse(text); } catch { return send(res, 502, { status: 'failure', reason: 'Upstream returned non-JSON' }); }
      delete body.apikey; // CricketData echoes the key in responses
      if (body.info) lastInfo = body.info;
      const ttl = config.cacheSeconds === 0 ? 0 : (TTL[endpoint] ?? config.cacheSeconds);
      if (up.ok && body.status === 'success' && ttl) cache.set(cacheKey, { body, until: Date.now() + ttl * 1000 });
      return send(res, up.ok ? 200 : up.status, body, { 'x-cache': 'MISS' });
    } catch (e) {
      return send(res, 502, { status: 'failure', reason: `Upstream request failed: ${String(e.message).split(config.apiKey).join('[redacted]')}` });
    }
  }

  function send(res, code, body, headers = {}) {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  function serveStatic(urlPath, res) {
    const rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  }

  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname === '/api/_status') return send(res, 200, { ok: true, mode: 'live', keyConfigured: !!config.apiKey, quota: lastInfo });
    const m = u.pathname.match(/^\/api\/([A-Za-z_]+)$/);
    if (m) return proxy(m[1], u.searchParams, res);
    return serveStatic(u.pathname, res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  createServer(config).listen(config.port, () => {
    console.log(`Super Cricket Fantasy running at http://localhost:${config.port}`);
    console.log(config.apiKey ? 'CricketData API key: configured (not shown)' : 'No API key found — the app will run in demo mode only.');
  });
}
