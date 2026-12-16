import { ROLES, ROLE_LABELS, MIN_TEAMS, MAX_TEAMS, validateLineup, validateSquad, mergeRules } from './rules.js';
import { DEFAULT_POINTS, scoreMatch } from './scoring.js';
import { getProvider } from './api.js';
import * as L from './league.js';
import { SITE } from '../site-config.js';

const STORE = 'ipl-fantasy-league:v1';
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const DEFAULT_TEAM_NAMES = ['Mumbai Mavericks', 'Chennai Chargers', 'Bengaluru Blasters', 'Kolkata Knights XI', 'Delhi Dynamos', 'Hyderabad Hawks',
  'Jaipur Jaguars', 'Punjab Panthers', 'Lucknow Lions', 'Ahmedabad Aces', 'Pune Pacers', 'Kochi Comets'];

let state = load() || {
  settings: { dataMode: SITE.proxyUrl ? 'live' : 'demo', apiBase: SITE.proxyUrl || '/api', myTeamId: null, points: DEFAULT_POINTS, pointsSource: 'app', ruleset: 0 },
  league: null, players: {}, matches: [],
};
// A newer deploy may have published a proxy URL after this browser saved settings.
if (SITE.proxyUrl && state.settings.apiBase === '/api') {
  state.settings.apiBase = SITE.proxyUrl;
  if (!state.league) state.settings.dataMode = 'live';
}
let tab = state.league ? (state.league.draft.done ? 'team' : 'draft') : 'setup';
let provider = getProvider(state.settings);
const ui = {
  week: null, filter: { q: '', role: '', team: '' }, edit: null, trade: { partner: null, give: new Set(), get: new Set() },
  setup: { name: 'Friends IPL League', count: 8, names: [...DEFAULT_TEAM_NAMES], series: [], seriesId: '' },
};

function load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } }
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function act(fn) { try { fn(); save(); render(); } catch (e) { toast(e.message); } }
const now = () => provider.now || new Date();
const P = id => state.players[id];
const teamById = id => state.league?.teams.find(t => t.id === id);
const myTeam = () => teamById(state.settings.myTeamId) || state.league?.teams[0];

// ---------------- Small UI helpers ----------------
const ICON = {
  team: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3 4 6v5h3v10h10V11h3V6l-4-3a4 4 0 0 1-8 0Z"/></svg>',
  weekly: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>',
  players: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  league: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8"/></svg>',
  draft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m15 18-6-6 6-6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>',
};
const TABS = [['team', 'Team'], ['weekly', 'Weekly'], ['players', 'Players'], ['league', 'League'], ['draft', 'Draft']];

function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function initials(s) { return String(s).split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase(); }
const avatar = (label, cls = '', key = label) => `<div class="avatar ${cls}" style="background:hsl(${hue(key)} 55% 40%)">${esc(initials(label))}</div>`;
const pos = role => `<span class="pos ${role}">${role}</span>`;
const os = p => (p.overseas ? '<span class="os" title="Overseas player">OS</span>' : '');
const fmt = n => (Math.round(n * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
const playerAvatar = p => avatar(p.name, 'sm', p.iplTeam || p.name); // player initials, colored by IPL team

function currentWeek() {
  const ws = state.league?.weeks || [];
  const n = now().toISOString().slice(0, 10);
  return (ws.find(w => n < w.end) || ws[ws.length - 1])?.n || 1;
}
function seasonPoints(id) {
  let s = 0;
  for (const ms of Object.values(state.league?.matchScores || {})) s += ms[id]?.points || 0;
  return s;
}
function isRegular(n) { const c = state.league.rules.regularSeasonWeeks; return !c || n <= c; }
function weekChips() {
  return `<div class="chips" role="tablist">${state.league.weeks.map(w => `<button class="chip ${w.n === ui.week ? 'active' : ''} ${isRegular(w.n) ? '' : 'dim'}" data-week="${w.n}">Week ${w.n}</button>`).join('') || '<span class="muted small">No fixtures yet</span>'}</div>`;
}
function filterBar() {
  const teams = [...new Set(Object.values(state.players).map(p => p.iplTeam))].sort();
  const f = ui.filter;
  return `<div class="search" style="margin-bottom:.6rem">${ICON.search}<input id="f-q" class="input" placeholder="Search players" value="${esc(f.q)}" autocomplete="off"></div>
    <div class="chips">
      <button class="chip ${!f.role ? 'active' : ''}" data-role="">All</button>
      ${ROLES.map(r => `<button class="chip ${f.role === r ? 'active' : ''}" data-role="${r}">${r}</button>`).join('')}
      <select id="f-team" class="chip" aria-label="IPL team"><option value="">All teams</option>${teams.map(t => `<option ${f.team === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
    </div>`;
}
function filteredPlayers(pred) {
  const f = ui.filter, q = f.q.toLowerCase();
  return Object.values(state.players).filter(p => pred(p) && (!q || p.name.toLowerCase().includes(q)) && (!f.role || p.role === f.role) && (!f.team || p.iplTeam === f.team))
    .sort((a, b) => seasonPoints(b.id) - seasonPoints(a.id) || (b.rating || 0) - (a.rating || 0) || a.name.localeCompare(b.name));
}
function playerItem(p, { right = '', meta = '', cls = '', lead = '' } = {}) {
  return `<li class="item ${cls}">${lead}${playerAvatar(p)}<div class="main"><div class="name">${esc(p.name)}${os(p)}</div>
    <div class="meta">${pos(p.role)} &nbsp;${esc(p.iplTeam)}${meta ? ` · ${meta}` : ''}</div></div>${right}</li>`;
}

// ---------------- Shell ----------------
function render() {
  const lg = state.league;
  if (!lg && !['setup', 'settings'].includes(tab)) tab = 'setup';
  if (lg && ui.week == null) ui.week = currentWeek();
  const page = ['setup', 'settings', 'trades', 'activity'].includes(tab);

  $('#appbar').innerHTML = page && lg
    ? `<button class="iconbtn" id="back" aria-label="Back">${ICON.back}</button><div class="title"><b>${{ settings: 'Settings', trades: 'Trades', activity: 'Activity', setup: 'League' }[tab]}</b><small>${esc(lg.name)}</small></div>`
    : `${avatar(lg?.name || 'Super Cricket', 'sq', lg?.name || 'x')}
       <div class="title"><b>${esc(lg?.name || 'Super Cricket Fantasy')}</b><small>${lg ? `Week ${ui.week} · ${esc((lg.seriesName || 'IPL').replace(/\s*\(.*\)\s*$/, ''))}${provider.mode === 'demo' ? ' · Demo' : ''}` : 'Create your league'}</small></div>
       ${lg ? `<div class="team-switch" title="Team you are managing">${avatar(myTeam().name, 'sm')}<select id="team-switch" aria-label="Managing team">${lg.teams.map(t => `<option value="${t.id}" ${t.id === myTeam().id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>` : ''}
       <button class="iconbtn" id="open-settings" aria-label="Settings">${ICON.gear}</button>`;

  $('#tabbar').hidden = !lg;
  $('#tabbar').innerHTML = TABS.map(([k, label]) => `<button data-tab="${k}" class="${tab === k ? 'active' : ''}">${ICON[k]}<span>${label}</span></button>`).join('');
  const entering = ui.lastTab !== tab;
  ui.lastTab = tab;
  $('#view').className = `view ${tab === 'draft' ? 'wide' : ''} ${entering ? 'enter' : ''}`;
  $('#view').innerHTML = VIEWS[tab]();
  document.body.classList.toggle('has-actionbar', !!$('#view .actionbar'));

  on('#back', 'click', () => { tab = ui.returnTo || 'team'; render(); });
  on('#open-settings', 'click', () => go('settings'));
  on('#team-switch', 'change', e => { state.settings.myTeamId = e.target.value; ui.edit = null; save(); render(); });
  document.querySelectorAll('#tabbar [data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; window.scrollTo(0, 0); render(); }));
  document.querySelectorAll('[data-week]').forEach(b => b.addEventListener('click', () => { ui.week = Number(b.dataset.week); render(); }));
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  BIND[tab]?.();
}
function go(t) { if (!['settings', 'trades', 'activity', 'setup'].includes(tab)) ui.returnTo = tab; tab = t; window.scrollTo(0, 0); render(); }

// ---------------- Views ----------------
const VIEWS = {
  setup() {
    const lg = state.league, s = ui.setup;
    if (lg) {
      return `<div class="card"><h2>${esc(lg.name)}</h2><p class="muted">${lg.teams.length} of max ${MAX_TEAMS} teams · ${Object.keys(state.players).length} players · ${L.seasonWeeks(lg).length} scoring weeks</p>
        <button class="btn danger" id="new-league">Start a new league</button></div>`;
    }
    return `
    <div style="text-align:center;margin:1rem 0 1.5rem">${avatar('Super Cricket', 'lg sq', 'ipl')}<div class="muted small" style="margin-top:.75rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase">Super Cricket Fantasy</div><h1>Create your league</h1>
      <p class="muted">Snake draft, weekly XI with captain &amp; vice-captain, pickups and trades.<br>Points-based: the highest season total wins.</p></div>
    <div class="card">
      <label class="field"><span>League name</span><input id="lg-name" class="input" value="${esc(s.name)}" maxlength="40"></label>
      <div class="field"><span>Data</span><div class="segmented">
        <button data-mode="demo" class="${state.settings.dataMode === 'demo' ? 'active' : ''}">Demo (fictional)</button>
        <button data-mode="live" class="${state.settings.dataMode === 'live' ? 'active' : ''}">Live · CricketData</button></div></div>
      <div class="field"><span>IPL season</span><div class="row" style="flex-wrap:nowrap">
        <select id="lg-series" class="input">${s.series.length ? s.series.map(x => `<option value="${esc(x.id)}" ${x.id === s.seriesId ? 'selected' : ''}>${esc(x.name)}</option>`).join('') : '<option value="">Tap "Find" to load seasons</option>'}</select>
        <button class="btn secondary" id="find-series">Find</button></div></div>
    </div>
    <div class="card">
      <div class="row"><div><div class="field" style="margin:0"><span>Number of teams</span></div><div class="muted small">${MIN_TEAMS}–${MAX_TEAMS} teams · max ${MAX_TEAMS}</div></div><div class="spacer"></div>
        <div class="stepper"><button class="pill-btn" id="dec" aria-label="Fewer teams" ${s.count <= MIN_TEAMS ? 'disabled' : ''}>−</button><output id="count">${s.count}</output>
        <button class="pill-btn" id="inc" aria-label="More teams" ${s.count >= MAX_TEAMS ? 'disabled' : ''}>+</button></div></div>
      <div class="section-title" style="margin-left:0">Team names</div>
      <div class="team-inputs">${s.names.slice(0, s.count).map((n, i) => `<label>${avatar(n || `T${i + 1}`, 'sm', n || i)}<input class="input" data-team-name="${i}" value="${esc(n)}" maxlength="30" aria-label="Team ${i + 1} name"></label>`).join('')}</div>
    </div>
    <button class="btn block" id="create">Create league &amp; go to draft</button>`;
  },

  team() {
    const lg = state.league, t = myTeam(), wk = ui.week;
    if (!lg.draft.done) return emptyDraft();
    const key = `${t.id}:${wk}`;
    const norm = l => JSON.stringify({ starters: [...l.starters].sort(), captain: l.captain || null, viceCaptain: l.viceCaptain || null });
    if (ui.edit?.key !== key) { const lu = L.getLineup(lg, t.id, wk, state.players); ui.edit = { key, starters: [...lu.starters], captain: lu.captain, viceCaptain: lu.viceCaptain, saved: norm(lu) }; }
    const e = ui.edit;
    const locked = L.isLocked(lg, wk, now());
    const squad = t.roster.map(P);
    const lineup = { starters: e.starters, captain: e.captain, viceCaptain: e.viceCaptain };
    const errs = validateLineup(lineup, squad, lg.rules);
    const dirty = norm(lineup) !== e.saved;
    const score = L.weekScore(lg, t.id, wk, state.players);
    const table = L.standings(lg, state.players);
    const rank = table.findIndex(r => r.teamId === t.id) + 1;
    const mine = table.find(r => r.teamId === t.id);
    const byRole = (a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || seasonPoints(b.id) - seasonPoints(a.id);
    const starters = squad.filter(p => e.starters.includes(p.id)).sort(byRole);
    const bench = squad.filter(p => !e.starters.includes(p.id)).sort(byRole);
    const capBadge = p => p.id === e.captain ? '<span class="badge-c">C</span>' : p.id === e.viceCaptain ? '<span class="badge-c vc">VC</span>' : '';
    const row = (p, slot, acts) => `<li class="lrow tap ${p.id === e.captain ? 'cap' : ''}" data-player="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)} options"><div>${slot}</div>
      <div style="min-width:0"><div class="name">${esc(p.name)}${capBadge(p)}${os(p)}</div><div class="meta">${esc(p.iplTeam)} · ${fmt(seasonPoints(p.id))} season pts</div></div>
      <div class="acts">${acts}</div><div class="pts">${fmt(score.perPlayer[p.id] ?? 0)}<small>wk ${wk}</small></div></li>`;
    const lockAt = lg.weeks.find(w => w.n === wk)?.lockAt;
    return `
    <div class="hero">${avatar(t.name, 'lg')}<div style="flex:1;min-width:0"><div class="label">My team</div><h2 style="margin:.1rem 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.name)}</h2>
      <div class="muted small">#${rank} of ${lg.teams.length} · ${fmt(mine.total)} season pts</div></div>
      <div class="stat"><div class="label">Week ${wk}</div><div class="big">${fmt(score.total)}</div></div></div>
    ${weekChips()}
    ${locked ? `<div class="banner warn">🔒 Week ${wk} is locked: its first IPL match has started.</div>`
      : errs.length ? `<div class="banner bad"><ul>${errs.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`
      : `<div class="banner ok">✓ Lineup is legal${lockAt ? ` · locks ${new Date(lockAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}</div>`}
    <div class="section-title"><span>Starting XI · ${starters.length}/${lg.rules.xiSize}</span><span>C ×${lg.rules.captainMultiplier} · VC ×${lg.rules.viceCaptainMultiplier}</span></div>
    <div class="card flush"><ul class="list">${starters.map(p => row(p, pos(p.role), locked ? '' :
        `<button class="pill-btn" data-bench="${p.id}" aria-label="Bench ${esc(p.name)}" title="Move to bench">${ICON.down}</button>`)).join('') || '<li class="empty">Your XI is empty: start players from the bench.</li>'}</ul></div>
    <div class="section-title"><span>Bench · ${bench.length}</span><span>${locked ? '' : 'Tap a player for C / VC'}</span></div>
    <div class="card flush"><ul class="list">${bench.map(p => row(p, '<span class="pos" style="background:var(--surface-3);color:var(--muted)">BN</span>', locked ? '' :
        `<button class="pill-btn" data-start="${p.id}" aria-label="Start ${esc(p.name)}" title="Move to XI">${ICON.up}</button>`)).join('') || '<li class="empty">Empty bench</li>'}</ul></div>
    <p class="muted small" style="margin:.5rem .25rem">XI rules: ${ROLES.map(r => `${r} ${lg.rules.xiRoles[r].min}–${lg.rules.xiRoles[r].max}`).join(' · ')} · max ${lg.rules.maxOverseasXI} overseas</p>
    <div class="row"><button class="btn secondary sm" data-go="trades">Trades</button><button class="btn secondary sm" data-go="activity">Activity</button></div>
    ${locked ? '' : `<div class="actionbar"><div class="inner"><button class="btn secondary" id="reset-lineup" ${dirty ? '' : 'disabled'}>Undo</button>
      <button class="btn block" id="save-lineup" ${dirty && !errs.length ? '' : 'disabled'}>${dirty ? (errs.length ? 'Fix lineup to save' : 'Save lineup') : '✓ Lineup saved'}</button></div></div>`}`;
  },

  weekly() {
    const lg = state.league, wk = ui.week;
    const w = lg.weeks.find(x => x.n === wk);
    const scored = w ? w.matchIds.filter(id => lg.matchScores[id]).length : 0;
    const rows = L.weekLeaderboard(lg, wk, state.players);
    const meta = Object.fromEntries(state.matches.map(m => [m.id, m]));
    const top = rows[0]?.total || 0;
    return `
    <div class="hero"><div style="flex:1"><div class="label">Week ${wk}${isRegular(wk) ? '' : ' · not counted'}</div><h2 style="margin:.1rem 0">${w ? `${fmtDate(w.start)} – ${fmtDate(w.end, -1)}` : 'No fixtures'}</h2>
      <div class="muted small">${w ? `${scored}/${w.matchIds.length} IPL matches scored` : ''}</div></div>
      <button class="btn sm" id="refresh">Refresh scores</button></div>
    ${weekChips()}
    <div class="section-title"><span>Weekly ranking</span><span>pts</span></div>
    <div class="card flush"><ul class="list">${rows.map((r, i) => `<li class="item ${r.teamId === myTeam().id ? 'me' : ''}"><div class="rank ${i === 0 && top ? 'gold' : ''}">${i + 1}</div>${avatar(r.name)}
      <div class="main"><div class="name">${esc(r.name)}</div><div class="meta">${r.teamId === myTeam().id ? 'You' : ''}${i === 0 && top ? (r.teamId === myTeam().id ? ' · ' : '') + 'Top score this week' : ''}</div></div>
      <div class="pts">${fmt(r.total)}</div></li>`).join('')}</ul></div>
    ${w ? `<div class="section-title"><span>IPL fixtures</span><span>${w.matchIds.length}</span></div>
    <div class="fixtures">${w.matchIds.map(id => { const m = meta[id] || {}; const st = lg.matchScores[id]?._final ? 'done' : lg.matchScores[id] ? 'live' : '';
      return `<div class="fixture"><b>${esc((m.name || id).split(',')[0])}</b><span class="dot ${st}"></span>${esc(m.status || (st ? 'Scored' : 'Upcoming'))}<div class="muted">${m.dateTimeGMT ? new Date(m.dateTimeGMT + 'Z').toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</div></div>`; }).join('')}</div>` : ''}`;
  },

  league() {
    const lg = state.league;
    const rows = L.standings(lg, state.players);
    const weeks = L.seasonWeeks(lg);
    const done = L.seasonComplete(lg, now());
    const max = Math.max(1, ...rows.flatMap(r => r.byWeek));
    return `
    ${done && rows[0] ? `<div class="hero">${avatar(rows[0].name, 'lg')}<div><div class="label">🏆 Champion</div><h2 style="margin:.1rem 0">${esc(rows[0].name)}</h2><div class="muted small">${fmt(rows[0].total)} pts over ${weeks.length} weeks</div></div></div>` : ''}
    <div class="section-title"><span>Season leaderboard</span><span>Total pts</span></div>
    <div class="card flush"><ul class="list">${rows.map((r, i) => `<li class="item ${r.teamId === myTeam().id ? 'me' : ''}"><div class="rank ${i === 0 && r.total ? 'gold' : ''}">${i + 1}</div>${avatar(r.name)}
      <div class="main"><div class="name">${esc(r.name)}</div>
        <div class="bars" title="Points by week">${r.byWeek.map((v, j) => `<i style="height:${Math.max(2, Math.round(v / max * 22))}px" class="${weeks[j]?.n === ui.week ? 'hi' : ''}" title="Week ${weeks[j]?.n}: ${fmt(v)}"></i>`).join('')}</div></div>
      <div class="pts">${fmt(r.total)}${i > 0 ? `<small>−${fmt(rows[0].total - r.total)}</small>` : '<small>leader</small>'}</div></li>`).join('')}</ul></div>
    <p class="muted small" style="margin:.25rem">Points-based league: no head-to-head. The highest total after ${weeks.length} regular-season weeks wins.</p>
    <div class="section-title"><span>League</span></div>
    <div class="card flush"><ul class="list">
      ${infoRow('Teams', `${lg.teams.length} / ${MAX_TEAMS} max`)}
      ${infoRow('Squad', `${lg.rules.squadSize} players · XI of ${lg.rules.xiSize} · ≤${lg.rules.maxOverseasXI} overseas`)}
      ${infoRow('Transfers', `${lg.rules.maxTransfersPerWeek} per week`)}
      ${infoRow('Data', provider.mode === 'demo' ? 'Demo (fictional)' : 'CricketData.org')}
    </ul></div>
    <div class="row"><button class="btn secondary sm" data-go="trades">Trades</button><button class="btn secondary sm" data-go="activity">Activity</button><button class="btn secondary sm" data-go="settings">Settings</button></div>`;
  },

  draft() {
    const lg = state.league, pick = L.currentPick(lg);
    const n = lg.teams.length, rounds = lg.rules.squadSize;
    const taken = L.rosteredIds(lg);
    const avail = filteredPlayers(p => !taken.has(p.id));
    const order = lg.draft.order.map(teamById);
    const cells = [];
    for (let r = 0; r < rounds; r++) for (let c = 0; c < n; c++) {
      const overall = r * n + (r % 2 === 0 ? c : n - 1 - c);
      const pk = lg.draft.picks[overall];
      cells.push(pk ? `<div class="cell ${P(pk.playerId).role}"><span>${r + 1}.${String(overall % n + 1).padStart(2, '0')}</span><b>${esc(P(pk.playerId).name)}</b><span>${P(pk.playerId).role} · ${esc(P(pk.playerId).iplTeam)}</span></div>`
        : overall === lg.draft.picks.length ? '<div class="cell now">ON THE CLOCK</div>' : `<div class="cell">${r + 1}.${String(overall % n + 1).padStart(2, '0')}</div>`);
    }
    const me = myTeam(), mine = me.roster.map(P);
    return `
    ${pick ? `<div class="clock">${avatar(teamById(pick.teamId).name)}<div style="flex:1"><div class="label">On the clock</div><b>${esc(teamById(pick.teamId).name)}</b>
        <div class="muted small">Round ${pick.round} · Pick ${pick.overall} of ${n * rounds}</div></div>
        <button class="btn secondary sm" id="auto-one">Auto-pick</button><button class="btn secondary sm" id="auto-all">Auto-draft rest</button></div>`
      : `<div class="banner ok">✓ Draft complete. Set your starting XI on the Team tab.</div>`}
    <div class="board-wrap"><div class="board" style="grid-template-columns:repeat(${n}, 112px)">
      ${order.map(t => `<div class="head">${avatar(t.name, 'sm')}<span>${esc(t.name)}</span></div>`).join('')}${cells.join('')}</div></div>
    <div class="row small muted" style="margin:.5rem .25rem">${ROLES.map(r => `${pos(r)} ${ROLE_LABELS[r]}`).join(' &nbsp; ')}</div>
    <div style="display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
      <div><div class="section-title"><span>Available players</span><span>${avail.length}</span></div>${filterBar()}
        <div class="card flush"><ul class="list">${avail.slice(0, 150).map(p => playerItem(p, { meta: `${fmt(seasonPoints(p.id))} pts`, right: pick ? `<button class="btn sm" data-draft="${p.id}">Draft</button>` : '' })).join('') || '<li class="empty">No players match.</li>'}</ul></div></div>
      <div><div class="section-title"><span>${esc(me.name)}</span><span>${mine.length}/${rounds}</span></div>
        <div class="chips">${ROLES.map(r => `<span class="chip">${r} ${mine.filter(p => p.role === r).length}</span>`).join('')}<span class="chip">OS ${mine.filter(p => p.overseas).length}</span></div>
        <div class="card flush"><ul class="list">${mine.map(p => playerItem(p)).join('') || '<li class="empty">No picks yet</li>'}</ul></div></div>
    </div>`;
  },

  players() {
    const lg = state.league, taken = L.rosteredIds(lg), t = myTeam();
    const list = filteredPlayers(() => true);
    const owner = id => lg.teams.find(x => x.roster.includes(id));
    const wk = currentWeek();
    return `
    <div class="row" style="margin-bottom:.6rem"><h2 style="margin:0">Players</h2><div class="spacer"></div>
      <span class="chip">${t.transfers[wk] || 0}/${lg.rules.maxTransfersPerWeek} adds this week</span></div>
    ${filterBar()}
    <div class="card flush"><ul class="list">${list.slice(0, 200).map(p => {
      const o = taken.has(p.id) ? owner(p.id) : null;
      return playerItem(p, {
        cls: o?.id === t.id ? 'me' : '',
        meta: o ? esc(o.name) : 'Free agent',
        right: `<div class="pts">${fmt(seasonPoints(p.id))}<small>pts</small></div>${!o && lg.draft.done ? `<button class="pill-btn add" data-add="${p.id}" aria-label="Add ${esc(p.name)}">+</button>` : ''}`,
      });
    }).join('') || '<li class="empty">No players match.</li>'}</ul></div>`;
  },

  trades() {
    const lg = state.league, me = myTeam();
    const others = lg.teams.filter(t => t.id !== me.id);
    if (!others.some(t => t.id === ui.trade.partner)) { ui.trade.partner = others[0]?.id; ui.trade.give.clear(); ui.trade.get.clear(); }
    const partner = teamById(ui.trade.partner);
    const pending = lg.trades.filter(x => x.status === 'pending');
    const names = ids => ids.map(id => esc(P(id).name)).join(', ');
    const pickList = (team, set, attr) => `<div class="card flush"><ul class="list">${team.roster.map(P).map(p => playerItem(p, { cls: set.has(p.id) ? 'me' : '', right: `<button class="pill-btn ${set.has(p.id) ? 'on' : ''}" ${attr}="${p.id}" aria-label="Select">${set.has(p.id) ? '✓' : '+'}</button>` })).join('')}</ul></div>`;
    return `
    <div class="section-title"><span>Trade with</span></div>
    <div class="chips">${others.map(t => `<button class="chip ${t.id === partner.id ? 'active' : ''}" data-partner="${t.id}">${esc(t.name)}</button>`).join('')}</div>
    <p class="muted small">${lg.rules.tradeDeadlineWeek ? `Trade deadline: end of week ${lg.rules.tradeDeadlineWeek}.` : 'No trade deadline.'} Both squads must stay legal after the trade.</p>
    <div style="display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
      <div><div class="section-title"><span>You give</span><span>${ui.trade.give.size}</span></div>${pickList(me, ui.trade.give, 'data-give')}</div>
      <div><div class="section-title"><span>You get</span><span>${ui.trade.get.size}</span></div>${pickList(partner, ui.trade.get, 'data-get')}</div>
    </div>
    <div class="actionbar"><div class="inner"><button class="btn block" id="propose" ${ui.trade.give.size || ui.trade.get.size ? '' : 'disabled'}>Propose trade (${ui.trade.give.size} for ${ui.trade.get.size})</button></div></div>
    <div class="section-title"><span>Pending</span><span>${pending.length}</span></div>
    ${pending.map(x => `<div class="card"><div class="row">${avatar(teamById(x.fromTeam).name, 'sm')}<b>${esc(teamById(x.fromTeam).name)}</b><span class="muted">→</span>${avatar(teamById(x.toTeam).name, 'sm')}<b>${esc(teamById(x.toTeam).name)}</b></div>
      <p class="small">Gives <b>${names(x.give) || 'nothing'}</b> for <b>${names(x.get) || 'nothing'}</b></p>
      ${x.toTeam === me.id ? `<div class="row"><button class="btn sm" data-accept="${x.id}">Accept</button><button class="btn secondary sm" data-reject="${x.id}">Reject</button></div>` : '<p class="muted small">Waiting on the other manager (switch teams at the top to respond).</p>'}</div>`).join('') || '<p class="muted small" style="margin:.25rem">No pending trades.</p>'}`;
  },

  activity() {
    return `<div class="card flush"><ul class="list">${state.league.log.slice(-60).reverse().map(l => `<li class="item small">${esc(l)}</li>`).join('') || '<li class="empty">Nothing yet.</li>'}</ul></div>`;
  },

  settings() {
    const lg = state.league;
    return `
    <div class="section-title"><span>Data source</span></div>
    <div class="card">
      <div class="field"><span>Mode</span><div class="segmented"><button data-set-mode="demo" class="${state.settings.dataMode === 'demo' ? 'active' : ''}">Demo</button><button data-set-mode="live" class="${state.settings.dataMode === 'live' ? 'active' : ''}">Live</button></div></div>
      <label class="field"><span>Proxy base URL</span><input id="set-base" class="input" value="${esc(state.settings.apiBase)}"></label>
      <button class="btn secondary sm" id="check-proxy">Check proxy</button>
      <p class="muted small">The API key lives only on the proxy (local <code>npm start</code> or your Cloudflare Worker). This page never asks for it or stores it.</p>
    </div>
    <div class="section-title"><span>Scoring</span></div>
    <div class="card">
      <div class="field"><span>Points source</span><div class="segmented"><button data-source="app" class="${state.settings.pointsSource !== 'cricketdata' ? 'active' : ''}">App points table</button><button data-source="cricketdata" class="${state.settings.pointsSource === 'cricketdata' ? 'active' : ''}">CricketData ruleset</button></div></div>
      <label class="field"><span>CricketData ruleset ID</span><input id="set-ruleset" class="input" type="number" min="0" value="${Number(state.settings.ruleset) || 0}"></label>
      <label class="field"><span>App points table (JSON)</span><textarea id="set-points" class="input">${esc(JSON.stringify(state.settings.points, null, 2))}</textarea></label>
    </div>
    <div class="section-title"><span>Squad rules</span></div>
    <div class="card"><label class="field"><span>Rules (JSON)${lg ? ' · applies to this league' : ''}</span><textarea id="set-rules" class="input">${esc(JSON.stringify(lg?.rules || mergeRules(), null, 2))}</textarea></label></div>
    <div class="actionbar"><div class="inner"><button class="btn block" id="save-settings">Save settings</button></div></div>
    <div class="section-title"><span>Backup</span></div>
    <div class="card row"><button class="btn secondary sm" id="export">Export league</button>
      <label class="btn secondary sm">Import<input type="file" id="import" accept=".json" hidden></label>
      ${lg ? '<button class="btn danger sm" id="new-league">Delete league</button>' : ''}</div>`;
  },
};

const infoRow = (k, v) => `<li class="item"><div class="main muted">${k}</div><div>${v}</div></li>`;
const fmtDate = (d, addDays = 0) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + addDays); return x.toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
const emptyDraft = () => `<div class="card empty"><h2>Draft first</h2><p>Your team appears here once the draft is complete.</p><button class="btn" data-tab-go="draft">Go to draft</button></div>`;

// ---------------- Events ----------------
const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
const onAll = (attr, fn) => document.querySelectorAll(`[${attr}]`).forEach(el => el.addEventListener('click', () => fn(el.getAttribute(attr))));
function bindFilters() {
  on('#f-q', 'input', e => { ui.filter.q = e.target.value; const p = e.target.selectionStart; render(); const el = $('#f-q'); el.focus(); el.setSelectionRange(p, p); });
  onAll('data-role', r => { ui.filter.role = r; render(); });
  on('#f-team', 'change', e => { ui.filter.team = e.target.value; render(); });
}

const BIND = {
  setup() {
    const s = ui.setup;
    on('#lg-name', 'input', e => { s.name = e.target.value; });
    document.querySelectorAll('[data-team-name]').forEach(el => el.addEventListener('input', e => { s.names[Number(el.dataset.teamName)] = e.target.value; }));
    on('#dec', 'click', () => { s.count = Math.max(MIN_TEAMS, s.count - 1); render(); });
    on('#inc', 'click', () => { s.count = Math.min(MAX_TEAMS, s.count + 1); render(); });
    onAll('data-mode', m => { state.settings.dataMode = m; provider = getProvider(state.settings); s.series = []; s.seriesId = ''; save(); render(); });
    on('#lg-series', 'change', e => { s.seriesId = e.target.value; });
    on('#find-series', 'click', async () => {
      try {
        s.series = await provider.findSeries('Indian Premier League');
        s.seriesId = s.series[0]?.id || '';
        if (!s.series.length) toast('No IPL series found.');
        render();
      } catch (e) { toast(`Could not load seasons: ${e.message}`); }
    });
    on('#create', 'click', async () => {
      if (!s.seriesId) return toast('Tap "Find" and choose an IPL season first.');
      const names = s.names.slice(0, s.count).map(x => x.trim());
      if (names.some(x => !x)) return toast('Give every team a name.');
      try {
        const probe = L.createLeague({ name: s.name, teamNames: names }); // validates count (max 12) and names
        toast('Loading players and fixtures…');
        const matches = await provider.seriesMatches(s.seriesId);
        const players = await provider.seriesPlayers(s.seriesId, matches);
        const needed = probe.teams.length * probe.rules.squadSize;
        if (Object.keys(players).length < needed) throw new Error(`Only ${Object.keys(players).length} players available; ${names.length} teams need ${needed}.`);
        const league = L.createLeague({ name: s.name.trim() || 'IPL Fantasy League', teamNames: names, seriesId: s.seriesId });
        league.seriesName = s.series.find(x => x.id === s.seriesId)?.name || '';
        L.setFixtures(league, matches);
        state = { ...state, league, players, matches };
        state.settings.myTeamId = league.teams[0].id;
        ui.week = null; ui.edit = null; tab = 'draft'; save(); render();
        toast(`${league.name} created with ${league.teams.length} teams. Time to draft!`);
      } catch (e) { toast(e.message); }
    });
    on('#new-league', 'click', deleteLeague);
  },
  draft() {
    bindFilters();
    const rank = p => seasonPoints(p.id) + (p.rating || 0);
    onAll('data-draft', id => act(() => L.draftPlayer(state.league, id, state.players)));
    on('#auto-one', 'click', () => act(() => L.autoPick(state.league, state.players, rank)));
    on('#auto-all', 'click', () => act(() => { while (L.currentPick(state.league)) L.autoPick(state.league, state.players, rank); }));
  },
  team() {
    on('[data-tab-go]', 'click', () => { tab = 'draft'; render(); });
    const e = ui.edit;
    if (!e) return;
    const setCap = id => { if (e.viceCaptain === id) e.viceCaptain = e.captain; e.captain = id; };
    const setVc = id => { if (e.captain === id) e.captain = e.viceCaptain; e.viceCaptain = id; };
    const locked = L.isLocked(state.league, ui.week, now());
    const sheetFor = id => {
      const p = P(id), starting = e.starters.includes(id);
      const s = L.weekScore(state.league, myTeam().id, ui.week, state.players).perPlayer[id] ?? 0;
      openSheet(`<div class="row" style="padding:0 1rem .75rem;flex-wrap:nowrap">${avatar(p.name, 'lg', p.iplTeam)}<div style="min-width:0"><h2 style="margin:0">${esc(p.name)}${os(p)}</h2>
          <div class="meta muted small">${pos(p.role)} &nbsp;${esc(p.iplTeam)}${p.country ? ` · ${esc(p.country)}` : ''}</div></div></div>
        <div class="row" style="padding:0 1rem 1rem;gap:1.5rem"><div><div class="label muted small">Week ${ui.week}</div><b style="font-size:1.3rem">${fmt(s)}</b></div>
          <div><div class="label muted small">Season</div><b style="font-size:1.3rem">${fmt(seasonPoints(id))}</b></div></div>
        ${locked ? '<p class="muted small" style="padding:0 1rem">This week is locked.</p>' : `<div style="display:grid;gap:.5rem;padding:0 1rem .5rem">
          ${starting ? `<button class="btn ${id === e.captain ? 'secondary' : ''}" data-sheet="cap" ${id === e.captain ? 'disabled' : ''}>${id === e.captain ? '✓ Captain' : `Make captain (×${state.league.rules.captainMultiplier})`}</button>
          <button class="btn secondary" data-sheet="vc" ${id === e.viceCaptain ? 'disabled' : ''}>${id === e.viceCaptain ? '✓ Vice-captain' : `Make vice-captain (×${state.league.rules.viceCaptainMultiplier})`}</button>
          <button class="btn secondary" data-sheet="bench">Move to bench</button>` : '<button class="btn" data-sheet="start">Start this player</button>'}</div>`}`,
        () => onAll('data-sheet', a => { closeSheet(); if (a === 'cap') setCap(id); if (a === 'vc') setVc(id); if (a === 'bench') document.querySelector(`[data-bench="${id}"]`)?.click(); if (a === 'start') document.querySelector(`[data-start="${id}"]`)?.click(); if (a === 'cap' || a === 'vc') render(); }));
    };
    document.querySelectorAll('[data-player]').forEach(el => {
      el.addEventListener('click', ev => { if (!ev.target.closest('button')) sheetFor(el.dataset.player); });
      el.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target === el) sheetFor(el.dataset.player); });
    });
    onAll('data-bench', id => { e.starters = e.starters.filter(x => x !== id); if (e.captain === id) e.captain = null; if (e.viceCaptain === id) e.viceCaptain = null; render(); });
    onAll('data-start', id => {
      const rules = state.league.rules;
      if (e.starters.length < rules.xiSize) { e.starters.push(id); return render(); }
      // XI full: swap out the weakest starter, preferring the same role so the XI stays legal.
      const inP = P(id);
      const cands = e.starters.map(P).filter(p => p.id !== e.captain && p.id !== e.viceCaptain);
      const legalSwap = p => !validateLineup({ starters: e.starters.map(x => (x === p.id ? id : x)), captain: e.captain, viceCaptain: e.viceCaptain }, myTeam().roster.map(P), rules).length;
      const pool = [...cands.filter(p => p.role === inP.role), ...cands.filter(p => p.role !== inP.role)];
      const out = pool.filter(legalSwap).sort((a, b) => seasonPoints(a.id) - seasonPoints(b.id))[0]
        || cands.filter(p => p.role === inP.role).sort((a, b) => seasonPoints(a.id) - seasonPoints(b.id))[0];
      if (!out) return toast('Bench a starter first.');
      e.starters = e.starters.map(x => (x === out.id ? id : x));
      toast(`${inP.name} in, ${out.name} to the bench.`);
      render();
    });
    on('#reset-lineup', 'click', () => { ui.edit = null; render(); });
    on('#save-lineup', 'click', () => act(() => {
      const lineup = { starters: e.starters, captain: e.captain, viceCaptain: e.viceCaptain };
      L.setLineup(state.league, myTeam().id, ui.week, lineup, state.players, now());
      e.saved = JSON.stringify(lineup);
      toast('Lineup saved.');
    }));
  },
  weekly() { on('#refresh', 'click', refreshScores); },
  league() {},
  activity() {},
  players() {
    bindFilters();
    onAll('data-add', id => {
      const t = myTeam();
      if (t.roster.length < state.league.rules.squadSize) return act(() => { L.addDrop(state.league, t.id, id, null, state.players, currentWeek()); toast(`${P(id).name} added.`); });
      openSheet(`<h2>Add ${esc(P(id).name)}: choose a player to drop</h2><ul class="list">${t.roster.map(P).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role)).map(p => playerItem(p, { meta: `${fmt(seasonPoints(p.id))} pts`, right: `<button class="btn danger sm" data-drop="${p.id}">Drop</button>` })).join('')}</ul>`,
        () => onAll('data-drop', drop => { closeSheet(); act(() => { L.addDrop(state.league, t.id, id, drop, state.players, currentWeek()); ui.edit = null; toast(`${P(id).name} added, ${P(drop).name} dropped.`); }); }));
    });
  },
  trades() {
    const tr = ui.trade;
    onAll('data-partner', id => { tr.partner = id; tr.get.clear(); render(); });
    onAll('data-give', id => { tr.give.has(id) ? tr.give.delete(id) : tr.give.add(id); render(); });
    onAll('data-get', id => { tr.get.has(id) ? tr.get.delete(id) : tr.get.add(id); render(); });
    on('#propose', 'click', () => act(() => {
      L.proposeTrade(state.league, myTeam().id, tr.partner, [...tr.give], [...tr.get]);
      tr.give.clear(); tr.get.clear();
      toast('Trade proposed.');
    }));
    onAll('data-accept', id => act(() => { L.respondTrade(state.league, id, true, state.players, currentWeek()); ui.edit = null; toast('Trade accepted.'); }));
    onAll('data-reject', id => act(() => { L.respondTrade(state.league, id, false, state.players, currentWeek()); toast('Trade rejected.'); }));
  },
  settings() {
    onAll('data-set-mode', m => { state.settings.dataMode = m; document.querySelectorAll('[data-set-mode]').forEach(b => b.classList.toggle('active', b.dataset.setMode === m)); });
    onAll('data-source', m => { state.settings.pointsSource = m; document.querySelectorAll('[data-source]').forEach(b => b.classList.toggle('active', b.dataset.source === m)); });
    on('#check-proxy', 'click', async () => {
      const s = await getProvider({ dataMode: 'live', apiBase: $('#set-base').value }).status();
      toast(s.ok ? `Proxy reachable · key ${s.keyConfigured ? 'configured' : 'NOT configured'}${s.quota ? ` · ${s.quota.hitsToday}/${s.quota.hitsLimit} hits today` : ''}` : 'Proxy not reachable. Locally run "npm start"; on Pages set your Worker URL.');
    });
    on('#save-settings', 'click', () => act(() => {
      state.settings.apiBase = $('#set-base').value.trim() || '/api';
      state.settings.points = JSON.parse($('#set-points').value);
      state.settings.ruleset = Number($('#set-ruleset').value) || 0;
      if (state.league) state.league.rules = mergeRules(JSON.parse($('#set-rules').value));
      provider = getProvider(state.settings);
      ui.edit = null;
      toast('Settings saved.');
    }));
    on('#export', 'click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${(state.league?.name || 'league').replace(/\W+/g, '-')}.json` }).click();
    });
    on('#import', 'change', async e => {
      try {
        const data = JSON.parse(await e.target.files[0].text());
        if (!data.league) throw new Error('Not a league file.');
        if (data.league.teams.length > MAX_TEAMS) throw new Error(`That league has more than ${MAX_TEAMS} teams.`);
        state = data; provider = getProvider(state.settings); ui.week = null; ui.edit = null; tab = 'team'; save(); render(); toast('League imported.');
      } catch (err) { toast(err.message); }
    });
    on('#new-league', 'click', deleteLeague);
  },
};

function deleteLeague() {
  if (!confirm('Delete this league from this browser? Export it first if you want a copy.')) return;
  state.league = null; state.players = {}; state.matches = []; ui.edit = null; ui.week = null; tab = 'setup'; save(); render();
}
function openSheet(html, bind) {
  const w = $('#sheet');
  w.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}<div style="padding:0 1rem"><button class="btn secondary block" id="sheet-cancel">Cancel</button></div></div>`;
  w.hidden = false;
  w.onclick = e => { if (e.target === w) closeSheet(); };
  $('#sheet-cancel').onclick = closeSheet;
  bind?.();
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }

// A match is final once it has a winner / result, or (for match_points, which
// carries no status) 8 hours after the start time.
function isFinal(card, meta) {
  if (card?.matchEnded || card?.matchWinner) return true;
  if (/won by|won\b|tied|no result|abandon|draw/i.test(card?.status || '')) return true;
  const start = new Date((meta?.dateTimeGMT || '') + 'Z');
  return !isNaN(start) && now() - start > 8 * 3600e3;
}

async function refreshScores() {
  const lg = state.league;
  const w = lg.weeks.find(x => x.n === ui.week);
  if (!w) return;
  const meta = Object.fromEntries(state.matches.map(m => [m.id, m]));
  const roles = Object.fromEntries(Object.values(state.players).map(p => [p.id, p.role]));
  const useCD = state.settings.pointsSource === 'cricketdata';
  let n = 0;
  const failed = [];
  toast('Refreshing scores…');
  for (const id of w.matchIds) {
    const m = meta[id];
    if (lg.matchScores[id]?._final) continue;
    if (m?.fantasyEnabled === false) continue; // not covered by CricketData's Fantasy API
    if (new Date((m?.dateTimeGMT || '') + 'Z') > now()) continue; // not started
    try {
      let scores, card = null;
      if (useCD) scores = await provider.matchPoints(id, state.settings.ruleset);
      else {
        card = await provider.scorecard(id);
        if (card?.scorecard?.length) scores = scoreMatch(card, { points: state.settings.points, roles });
      }
      if (!scores || !Object.keys(scores).length) continue;
      scores._final = isFinal(card, m);
      if (card?.status && m) m.status = card.status;
      lg.matchScores[id] = scores;
      n++;
    } catch (e) { failed.push(`${m?.name || id}: ${e.message}`); }
  }
  save(); render();
  toast(failed.length ? `Updated ${n}; ${failed.length} failed (${failed[0]})` : `Updated ${n} match(es).`);
}

document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
render();
