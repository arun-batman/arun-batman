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

/** Convert /match_points `data` into the same shape scoreMatch() returns. */
export function pointsFromMatchPoints(data) {
  const out = {};
  const touch = (p, key, pts) => {
    if (!p?.id) return;
    const e = (out[p.id] ||= { id: p.id, name: p.name || p.id, points: 0, breakdown: {} });
    e.breakdown[key] = (e.breakdown[key] || 0) + (Number(p.points) || 0);
    if (pts) e.points += Number(p.points) || 0;
  };
  for (const inn of data?.innings || []) {
    for (const p of inn.batting || []) touch(p, 'batting');
    for (const p of inn.bowling || []) touch(p, 'bowling');
    for (const p of inn.catching || []) touch(p, 'fielding');
  }
  // `totals` is authoritative for the player's match total.
  if (Array.isArray(data?.totals) && data.totals.length) {
    for (const e of Object.values(out)) e.points = 0;
    for (const t of data.totals) {
      const e = (out[t.id] ||= { id: t.id, name: t.name || t.id, points: 0, breakdown: {} });
      e.points = Number(t.points) || 0;
    }
  } else {
    for (const e of Object.values(out)) e.points = Object.values(e.breakdown).reduce((a, b) => a + b, 0);
  }
  return out;
}

function liveProvider(apiBase) {
  async function call(endpoint, params = {}) {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${apiBase}/${endpoint}${qs ? `?${qs}` : ''}`);
    const body = await res.json().catch(() => ({ status: 'failure', reason: `Proxy error ${res.status}` }));
    if (!res.ok || (body.status && body.status !== 'success')) throw new Error(body.reason || `Proxy error ${res.status}`);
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
    /**
     * Player pool for a series. CricketData documents series_squad as
     * "coming soon", so if it fails or is empty we fall back to the Fantasy
     * match_squad API (paid plan) for fantasy-enabled matches until every team
     * in the series has a squad.
     */
    async seriesPlayers(id, matches = []) {
      try {
        const squads = (await call('series_squad', { id })).data;
        const players = playersFromSquads(squads);
        if (Object.keys(players).length) return players;
      } catch { /* fall through */ }
      const teams = new Set(matches.flatMap(m => m.teams || []));
      const have = new Map();
      for (const m of matches) {
        if (m.fantasyEnabled === false) continue;
        if (teams.size && (m.teams || []).every(t => have.has(t))) continue;
        try {
          for (const sq of (await call('match_squad', { id: m.id })).data || []) if (!have.has(sq.teamName)) have.set(sq.teamName, sq);
        } catch { /* match not available in the Fantasy API */ }
        if (teams.size && [...teams].every(t => have.has(t))) break;
      }
      if (!have.size) throw new Error('No squads available yet: series_squad is not offered and match_squad needs the CricketData Fantasy (paid) plan.');
      return playersFromSquads([...have.values()]);
    },
    async scorecard(id) {
      return (await call('match_scorecard', { id })).data;
    },
    async matchPoints(id, ruleset = 0) {
      return pointsFromMatchPoints((await call('match_points', { id, ruleset })).data);
    },
    async status() {
      try { return await (await fetch(`${apiBase}/_status`)).json(); } catch { return { ok: false }; }
    },
  };
}

export function getProvider(settings) {
  return settings.dataMode === 'live' ? liveProvider(settings.apiBase || '/api') : demoProvider();
}
