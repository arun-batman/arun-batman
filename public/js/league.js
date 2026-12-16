// NFL-fantasy-style league engine: snake draft, weekly lineups, free-agent
// pickups and trades, ranked on a cumulative points leaderboard (highest
// season total wins; no head-to-head). Pure functions over a
// plain JSON state object so it can be saved, exported and tested.
import { mergeRules, canAdd, validateSquad, validateLineup, autoLineup, MIN_TEAMS, MAX_TEAMS } from './rules.js';
import { lineupPoints } from './scoring.js';

export function createLeague({ name, teamNames, rules = {}, seriesId = null }) {
  const names = (teamNames || []).map(n => String(n).trim()).filter(Boolean);
  if (names.length < MIN_TEAMS) throw new Error(`A league needs at least ${MIN_TEAMS} teams.`);
  if (names.length > MAX_TEAMS) throw new Error(`A league can have at most ${MAX_TEAMS} teams (you entered ${names.length}).`);
  if (new Set(names.map(n => n.toLowerCase())).size !== names.length) throw new Error('Team names must be unique.');
  teamNames = names;
  const teams = teamNames.map((n, i) => ({ id: `t${i + 1}`, name: n, roster: [], waiverPriority: i + 1, transfers: {} }));
  return {
    version: 1,
    name,
    seriesId,
    rules: mergeRules(rules),
    teams,
    draft: { order: shuffle(teams.map(t => t.id)), picks: [], done: false },
    weeks: [],          // [{ n, start, end, matchIds: [] }]
    lineups: {},        // `${teamId}:${week}` -> { starters, captain, viceCaptain }
    matchScores: {},    // matchId -> scoreMatch() output
    trades: [],
    log: [],
  };
}

function shuffle(a) {
  const arr = [...a];
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

// ---------- Draft ----------
export function currentPick(league) {
  const { order, picks } = league.draft;
  const n = order.length;
  const total = n * league.rules.squadSize;
  if (picks.length >= total) return null;
  const round = Math.floor(picks.length / n);
  const idx = picks.length % n;
  const teamId = round % 2 === 0 ? order[idx] : order[n - 1 - idx]; // snake
  return { overall: picks.length + 1, round: round + 1, teamId };
}

export function rosteredIds(league) {
  return new Set(league.teams.flatMap(t => t.roster));
}

export function draftPlayer(league, playerId, players) {
  const pick = currentPick(league);
  if (!pick) throw new Error('The draft is complete.');
  if (rosteredIds(league).has(playerId)) throw new Error('Player already drafted.');
  const team = league.teams.find(t => t.id === pick.teamId);
  const squad = team.roster.map(id => players[id]);
  const errs = canAdd(squad, players[playerId], league.rules);
  if (errs.length) throw new Error(errs[0]);
  team.roster.push(playerId);
  league.draft.picks.push({ ...pick, playerId });
  league.log.push(`Pick ${pick.overall}: ${team.name} took ${players[playerId].name}`);
  if (!currentPick(league)) league.draft.done = true;
  return pick;
}

/** Best legal available player for the team on the clock (for auto-draft). */
export function autoPick(league, players, rank = p => p.rating || 0) {
  const pick = currentPick(league);
  if (!pick) return null;
  const team = league.teams.find(t => t.id === pick.teamId);
  const squad = team.roster.map(id => players[id]);
  const taken = rosteredIds(league);
  const pool = Object.values(players).filter(p => !taken.has(p.id)).sort((a, b) => rank(b) - rank(a));
  const choice = pool.find(p => canAdd(squad, p, league.rules).length === 0);
  if (!choice) throw new Error('No legal player left for this team.');
  return draftPlayer(league, choice.id, players);
}

// ---------- Weeks & schedule ----------
/** Group IPL fixtures into fantasy weeks (Mon–Sun, like NFL weeks). */
export function buildWeeks(matches) {
  const byWeek = new Map();
  for (const m of matches) {
    const d = new Date(m.dateTimeGMT ? m.dateTimeGMT + (m.dateTimeGMT.endsWith('Z') ? '' : 'Z') : m.date);
    if (isNaN(d)) continue;
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    const key = monday.toISOString().slice(0, 10);
    if (!byWeek.has(key)) byWeek.set(key, []);
    byWeek.get(key).push({ id: m.id, start: d.toISOString() });
  }
  return [...byWeek.keys()].sort().map((k, i) => {
    const ms = byWeek.get(k).sort((a, b) => a.start.localeCompare(b.start));
    const end = new Date(k); end.setUTCDate(end.getUTCDate() + 7);
    return { n: i + 1, start: k, end: end.toISOString().slice(0, 10), lockAt: ms[0].start, matchIds: ms.map(x => x.id) };
  });
}

export function setFixtures(league, matches) {
  league.weeks = buildWeeks(matches);
}

/** Weeks that count towards the season total. */
export function seasonWeeks(league) {
  const cap = league.rules.regularSeasonWeeks;
  return league.weeks.filter(w => !cap || w.n <= cap);
}

// ---------- Lineups ----------
export function isLocked(league, week, now = new Date()) {
  const w = league.weeks.find(x => x.n === week);
  return !!w && new Date(w.lockAt) <= now;
}

export function getLineup(league, teamId, week, players) {
  const key = `${teamId}:${week}`;
  if (league.lineups[key]) return league.lineups[key];
  const team = league.teams.find(t => t.id === teamId);
  const squad = team.roster.map(id => players[id]).filter(Boolean);
  // Carry the previous week's lineup forward (like NFL leagues) while it is
  // still legal for the current roster; otherwise auto-fill.
  for (let w = week - 1; w >= 1; w--) {
    const prev = league.lineups[`${teamId}:${w}`];
    if (prev) { if (!validateLineup(prev, squad, league.rules).length) return prev; break; }
  }
  // Rank by points scored BEFORE this week (no hindsight), then pre-season rating.
  const form = pointsBefore(league, week);
  return autoLineup(squad, league.rules, p => (form[p.id] || 0) * 1000 + (p.rating || 0));
}

/** Each player's fantasy points from weeks before `week`. */
export function pointsBefore(league, week) {
  const out = {};
  for (const w of league.weeks) {
    if (w.n >= week) continue;
    for (const id of w.matchIds) for (const [pid, e] of Object.entries(league.matchScores[id] || {})) if (e?.points !== undefined) out[pid] = (out[pid] || 0) + e.points;
  }
  return out;
}

export function setLineup(league, teamId, week, lineup, players, now = new Date()) {
  if (isLocked(league, week, now)) throw new Error(`Week ${week} lineups are locked.`);
  const team = league.teams.find(t => t.id === teamId);
  const errs = validateLineup(lineup, team.roster.map(id => players[id]), league.rules);
  if (errs.length) throw new Error(errs.join(' '));
  league.lineups[`${teamId}:${week}`] = lineup;
}

// ---------- Scoring & standings ----------
export function weekScore(league, teamId, week, players) {
  const w = league.weeks.find(x => x.n === week);
  if (!w) return { total: 0, perPlayer: {} };
  const scores = w.matchIds.map(id => league.matchScores[id]).filter(Boolean);
  return lineupPoints(getLineup(league, teamId, week, players), scores, league.rules);
}

/**
 * Points-based leaderboard (no head-to-head): every team's weekly XI score is
 * added up, and the highest total at the end of the regular season wins.
 */
export function standings(league, players) {
  const weeks = seasonWeeks(league);
  return league.teams.map(t => {
    const byWeek = weeks.map(w => weekScore(league, t.id, w.n, players).total);
    const total = Math.round(byWeek.reduce((a, b) => a + b, 0) * 10) / 10;
    const best = byWeek.length ? Math.max(...byWeek) : 0;
    return { teamId: t.id, name: t.name, byWeek, total, best };
  }).sort((a, b) => b.total - a.total || b.best - a.best);
}

/** Leaderboard for one week. */
export function weekLeaderboard(league, week, players) {
  return league.teams
    .map(t => ({ teamId: t.id, name: t.name, total: weekScore(league, t.id, week, players).total }))
    .sort((a, b) => b.total - a.total);
}

/** True once the last regular-season week is over and every scored match is final. */
export function seasonComplete(league, now = new Date()) {
  const weeks = seasonWeeks(league);
  if (!weeks.length || new Date(weeks[weeks.length - 1].end) > now) return false;
  return weeks.every(w => w.matchIds.every(id => !league.matchScores[id] || league.matchScores[id]._final));
}

// ---------- Free agents (waivers) & trades ----------
export function addDrop(league, teamId, addId, dropId, players, week) {
  const team = league.teams.find(t => t.id === teamId);
  if (rosteredIds(league).has(addId)) throw new Error('That player is on another roster.');
  const used = team.transfers[week] || 0;
  if (used >= league.rules.maxTransfersPerWeek) throw new Error(`Transfer limit reached for week ${week}.`);
  if (!dropId && team.roster.length >= league.rules.squadSize) throw new Error('Your squad is full: choose a player to drop.');
  const next = team.roster.filter(id => id !== dropId).concat(addId);
  if (dropId && !team.roster.includes(dropId)) throw new Error('Drop a player from your own roster.');
  const errs = validateSquad(next.map(id => players[id]), league.rules, { complete: next.length >= league.rules.squadSize });
  if (errs.length) throw new Error(errs[0]);
  team.roster = next;
  team.transfers[week] = used + 1;
  // Remove dropped player from any unlocked lineups
  for (const [k, l] of Object.entries(league.lineups)) {
    if (k.startsWith(teamId + ':') && l.starters.includes(dropId) && !isLocked(league, Number(k.split(':')[1]))) delete league.lineups[k];
  }
  league.log.push(`${team.name} added ${players[addId].name}${dropId ? ` and dropped ${players[dropId].name}` : ''}`);
}

export function proposeTrade(league, fromTeam, toTeam, give, get) {
  const t = { id: `tr${league.trades.length + 1}`, fromTeam, toTeam, give, get, status: 'pending' };
  league.trades.push(t);
  return t;
}

export function respondTrade(league, tradeId, accept, players, week) {
  const t = league.trades.find(x => x.id === tradeId);
  if (!t || t.status !== 'pending') throw new Error('No such pending trade.');
  if (!accept) { t.status = 'rejected'; return t; }
  if (league.rules.tradeDeadlineWeek && week > league.rules.tradeDeadlineWeek) throw new Error('The trade deadline has passed.');
  const a = league.teams.find(x => x.id === t.fromTeam), b = league.teams.find(x => x.id === t.toTeam);
  if (!t.give.every(id => a.roster.includes(id)) || !t.get.every(id => b.roster.includes(id))) throw new Error('Rosters changed; trade is no longer valid.');
  const aNext = a.roster.filter(id => !t.give.includes(id)).concat(t.get);
  const bNext = b.roster.filter(id => !t.get.includes(id)).concat(t.give);
  const errs = [...validateSquad(aNext.map(id => players[id]), league.rules), ...validateSquad(bNext.map(id => players[id]), league.rules)];
  if (errs.length) throw new Error(errs[0]);
  a.roster = aNext; b.roster = bNext; t.status = 'accepted';
  league.log.push(`Trade: ${a.name} ⇄ ${b.name}`);
  return t;
}
