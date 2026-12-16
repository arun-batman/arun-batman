import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';

const KEY = 'worker-secret-key-123456';
const env = { CRICKETDATA_API_KEY: KEY, ALLOWED_ORIGINS: 'https://arun-batman.github.io', CACHE_SECONDS: '60' };
const ORIGIN = { origin: 'https://arun-batman.github.io' };

function memCache() {
  const m = new Map();
  return { async match(r) { const v = m.get(r.url); return v ? new Response(v) : undefined; }, async put(r, res) { m.set(r.url, await res.text()); } };
}

test('worker adds key server-side, redacts it, caches, and sets CORS for the Pages origin', async () => {
  const calls = [];
  const fetchImpl = async url => { calls.push(url); return new Response(JSON.stringify({ apikey: KEY, status: 'success', data: { echo: url } })); };
  const cache = memCache();
  const req = () => new Request('https://proxy.example/api/series?search=IPL&apikey=evil', { headers: ORIGIN });
  const r = await worker.fetch(req(), env, null, { fetchImpl, cache });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://arun-batman.github.io');
  const text = await r.text();
  assert.ok(!text.includes(KEY), 'key must not reach the browser');
  assert.equal(JSON.parse(text).apikey, undefined);
  assert.match(calls[0], /^https:\/\/api\.cricapi\.com\/v1\/series\?apikey=worker-secret-key-123456&search=IPL$/);
  const r2 = await worker.fetch(req(), env, null, { fetchImpl, cache });
  assert.equal(r2.headers.get('x-cache'), 'HIT');
  assert.equal(calls.length, 1);
});

test('worker refuses other origins, unknown endpoints, and missing key', async () => {
  const fetchImpl = async () => { throw new Error('should not be called'); };
  const evil = await worker.fetch(new Request('https://p/api/series', { headers: { origin: 'https://evil.example' } }), env, null, { fetchImpl });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  const noOrigin = await worker.fetch(new Request('https://p/api/series'), env, null, { fetchImpl });
  assert.equal(noOrigin.status, 403);
  const bad = await worker.fetch(new Request('https://p/api/delete_everything', { headers: ORIGIN }), env, null, { fetchImpl });
  assert.equal(bad.status, 404);
  const nokey = await worker.fetch(new Request('https://p/api/series', { headers: ORIGIN }), { ...env, CRICKETDATA_API_KEY: '' }, null, { fetchImpl });
  assert.equal(nokey.status, 503);
  const st = await (await worker.fetch(new Request('https://p/api/_status', { headers: ORIGIN }), env, null, { fetchImpl })).json();
  assert.deepEqual(st, { ok: true, mode: 'live', keyConfigured: true });
  const pre = await worker.fetch(new Request('https://p/api/series', { method: 'OPTIONS', headers: ORIGIN }), env, null, { fetchImpl });
  assert.equal(pre.status, 204);
});
