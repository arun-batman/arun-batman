#!/usr/bin/env node
// Pre-deploy gate. Fails (exit 1) if publishing ./public as a static site would
// expose the CricketData.org API key, or if the key is tracked by git.
//
// Checks:
//  1. The literal key value (from env / .env / config.local.json) in any file
//     under the publish directory or in any git-tracked file.
//  2. Secret files (config.local.json, .env) inside the publish directory.
//  3. Browser code that calls api.cricapi.com directly or builds an `apikey=`
//     query: on a static host that can only work by shipping the key to every
//     visitor.
//  4. Architecture: the static site needs a server-side proxy to reach the API.
//     GitHub Pages cannot run one, so live data on Pages requires either
//     exposing the key in the browser (refused) or a separately hosted proxy.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../server/proxy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLISH = path.resolve(ROOT, process.argv[2] || 'public');
let proxyUrl = process.env.PUBLIC_PROXY_URL || '';
try {
  const site = fs.readFileSync(path.join(PUBLISH, 'site-config.js'), 'utf8').match(/proxyUrl:\s*'([^']*)'/);
  if (!proxyUrl && site) proxyUrl = site[1];
} catch {}
const { apiKey } = loadConfig();
const problems = [], notes = [];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
const rel = f => path.relative(ROOT, f);

for (const f of walk(PUBLISH)) {
  const base = path.basename(f);
  if (base === 'config.local.json' || base === '.env' || base.startsWith('.env.')) problems.push(`Secret file in publish dir: ${rel(f)}`);
  const text = fs.readFileSync(f, 'utf8');
  if (apiKey && text.includes(apiKey)) problems.push(`API key value found in ${rel(f)}`);
  if (/\.(m?js|html)$/.test(f)) {
    if (/api\.cricapi\.com/.test(text)) problems.push(`${rel(f)} calls api.cricapi.com directly from the browser (would need the key client-side)`);
    if (/apikey\s*[=:]\s*['"`][^'"`$]{8,}/i.test(text)) problems.push(`${rel(f)} contains what looks like a hard-coded apikey`);
  }
}

try {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const t of tracked) {
    if (/(^|\/)(config\.local\.json|\.env)$/.test(t)) problems.push(`Secret file is tracked by git: ${t}`);
    if (apiKey) {
      try { if (fs.readFileSync(path.join(ROOT, t), 'utf8').includes(apiKey)) problems.push(`API key value committed in ${t}`); } catch {}
    }
  }
} catch { notes.push('Not a git checkout; skipped tracked-file scan.'); }

if (!apiKey) notes.push('No local API key found, so the literal-value scan was skipped (pattern checks still ran).');

// Architecture check
const apiJs = fs.readFileSync(path.join(PUBLISH, 'js/api.js'), 'utf8');
const usesProxy = /\$\{apiBase\}\//.test(apiJs);
let liveOnStaticHost;
if (!usesProxy) liveOnStaticHost = 'UNKNOWN';
else if (proxyUrl) liveOnStaticHost = `OK via proxy at ${proxyUrl} (key stays on that server)`;
else liveOnStaticHost = 'NOT AVAILABLE: the site reaches the API only through the /api proxy, and GitHub Pages cannot run it. Live data on Pages would need the key in the browser (exposed) or a separately hosted proxy.';

console.log('Key exposure check');
console.log('  publish dir :', rel(PUBLISH) || '.');
console.log('  key in site :', problems.length ? 'PROBLEMS FOUND' : 'none found');
console.log('  live data on a static host:', liveOnStaticHost);
for (const n of notes) console.log('  note:', n);
if (problems.length) {
  console.error('\nDO NOT DEPLOY:');
  for (const p of problems) console.error('  -', p);
  process.exit(1);
}
if (!proxyUrl && process.argv.includes('--require-live')) {
  console.error('\nDO NOT DEPLOY with live data: no server-side proxy is configured (set PUBLIC_PROXY_URL to your Worker URL).');
  process.exit(2);
}
