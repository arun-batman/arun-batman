import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/proxy.mjs';

const KEY = 'test-key-1234567890';

function start(fetchImpl, apiKey = KEY) {
  const srv = createServer({ apiKey, port: 0, cacheSeconds: 60 }, fetchImpl);
  return new Promise(r => srv.listen(0, () => r({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}

test('proxy adds the key server-side, strips client keys, redacts echoes, caches', async () => {
  const calls = [];
  const { srv, base } = await start(async url => {
    calls.push(url);
    return new Response(JSON.stringify({ apikey: KEY, status: 'success', data: { echo: url }, info: { hitsToday: 1, hitsLimit: 100 } }), { status: 200 });
  });
  try {
    const r = await fetch(`${base}/api/series?search=IPL&apikey=evil`);
    const body = await r.json();
    assert.equal(r.status, 200);
    assert.match(calls[0], /^https:\/\/api\.cricapi\.com\/v1\/series\?apikey=test-key-1234567890&search=IPL$/);
    assert.ok(!JSON.stringify(body).includes(KEY), 'key must not reach the browser');
    assert.equal(body.apikey, undefined, 'echoed apikey field is dropped');
    assert.ok(!calls[0].includes('evil'));
    await fetch(`${base}/api/series?search=IPL`);
    assert.equal(calls.length, 1, 'second call served from cache');
    const st = await (await fetch(`${base}/api/_status`)).json();
    assert.equal(st.keyConfigured, true);
    assert.ok(!JSON.stringify(st).includes(KEY));
    assert.equal((await fetch(`${base}/api/not_allowed`)).status, 404);
    assert.equal((await fetch(`${base}/../config.local.json`)).status, 404);
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /Super Cricket Fantasy/);
  } finally { srv.close(); }
});

test('proxy without a key refuses API calls', async () => {
  const { srv, base } = await start(async () => { throw new Error('should not be called'); }, '');
  try { assert.equal((await fetch(`${base}/api/series`)).status, 503); } finally { srv.close(); }
});
