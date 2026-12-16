// Data access. The browser NEVER holds the CricketData.org API key: it calls
// `${apiBase}/<endpoint>` on the local proxy (server/proxy.mjs), which adds
// the key on the server side. With no proxy available, use demo mode.
import { demoProvider } from './demo-data.js';

export function normaliseRole(role = '') {
  const r = role.toLowerCase();
  if (r.includes('wk') || r.includes('keeper')) return 'WK';
  if (r.includes('allrounder') || r.includes('all-rounder') || r.includes('all rounder')) return 'AR';
  if (r.includes('bowl')) return 'BOWL';
  return 'BAT';
}

/** Flatten /series_squad into a player map keyed by player id. */
export function playersFromSquads(squads, homeCountry = 'India') {
  const players = {};
  for (const team of squads || []) {
    for (const p of team.players || []) {
      players[p.id] = {
        id: p.id,
        name: p.name,
        role: normaliseRole(p.role),
        rawRole: p.role || '',
        iplTeam: team.shortname || team.teamName,
        country: p.country || '',
        overseas: !!p.country && p.country !== homeCountry,
        img: p.playerImg || '',
        rating: 0,
      };
    }
  }
  return players;
}

function liveProvider(apiBase) {
  async function call(endpoint, params = {}) {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${apiBase}/${endpoint}${qs ? `?${qs}` : ''}`);
    if (!res.ok) throw new Error(`Proxy error ${res.status}: ${await res.text()}`);
    const body = await res.json();
    if (body.status && body.status !== 'success') throw new Error(body.reason || body.status);
    return body;
  }
  return {
    mode: 'live',
    async findSeries(search = 'Indian Premier League') {
      return (await call('series', { search, offset: 0 })).data || [];
    },
    async seriesMatches(id) {
      return (await call('series_info', { id })).data?.matchList || [];
    },
    async seriesPlayers(id) {
      return playersFromSquads((await call('series_squad', { id })).data);
    },
    async scorecard(id) {
      return (await call('match_scorecard', { id })).data;
    },
    async status() {
      try { return await (await fetch(`${apiBase}/_status`)).json(); } catch { return { ok: false }; }
    },
  };
}

export function getProvider(settings) {
  return settings.dataMode === 'live' ? liveProvider(settings.apiBase || '/api') : demoProvider();
}
