import { ROLES, ROLE_LABELS, validateLineup, validateSquad, mergeRules } from './rules.js';
import { DEFAULT_POINTS, scoreMatch } from './scoring.js';
import { getProvider } from './api.js';
import * as L from './league.js';
import { SITE } from '../site-config.js';

const STORE = 'ipl-fantasy-league:v1';
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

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
const ui = { week: null, filter: { q: '', role: '', team: '' } };

function load() { try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; } }
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function act(fn) { try { fn(); save(); render(); } catch (e) { toast(e.message); } }
const now = () => provider.now || new Date();
const P = id => state.players[id];
const roleTag = p => `<span class="role">${p.role}</span>${p.overseas ? '<span class="os" title="Overseas">OS</span>' : ''}`;
const teamName = id => state.league?.teams.find(t => t.id === id)?.name || '—';
const myTeam = () => state.league?.teams.find(t => t.id === state.settings.myTeamId) || state.league?.teams[0];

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

// ---------------- Rendering ----------------
function render() {
  document.querySelectorAll('#tabs button').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tab);
    b.disabled = !state.league && b.dataset.tab !== 'setup' && b.dataset.tab !== 'settings';
  });
  $('#league-name').textContent = state.league?.name || 'IPL Fantasy League';
  $('#mode-badge').textContent = provider.mode === 'demo' ? 'Demo data (fictional)' : 'Live: CricketData.org';
  const sw = $('#team-switch');
  sw.innerHTML = (state.league?.teams || []).map(t => `<option value="${t.id}" ${t.id === myTeam()?.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  sw.parentElement.style.visibility = state.league ? 'visible' : 'hidden';
  if (ui.week == null && state.league) ui.week = currentWeek();
  $('#view').innerHTML = VIEWS[tab]();
  BIND[tab]?.();
}

const VIEWS = {
  setup() {
    const lg = state.league;
    return `
    <div class="card">
      <h2>${lg ? esc(lg.name) : 'Create a league'}</h2>
      ${lg ? `<p class="muted">${lg.teams.length} teams · ${Object.keys(state.players).length} players in the pool · ${L.seasonWeeks(lg).length} scoring weeks · highest season points total wins.</p>
        <div class="row"><button class="btn ghost" id="new-league">Start a new league</button></div>`
      : `
      <p class="muted">Works like an NFL fantasy league — snake draft, a weekly starting XI with captain and vice-captain, free-agent pickups and trades — but it's points-based: every team's weekly score is added up and the highest total at the end of the regular season wins.</p>
      <div class="grid2">
        <label>League name<br><input id="lg-name" value="Friends IPL League" style="width:100%"></label>
        <label>Data source<br><select id="lg-mode">
          <option value="demo" ${state.settings.dataMode === 'demo' ? 'selected' : ''}>Demo (fictional players, no key needed)</option>
          <option value="live" ${state.settings.dataMode === 'live' ? 'selected' : ''}>Live CricketData.org via local proxy</option></select></label>
      </div>
      <div class="row" style="margin-top:.6rem"><button class="btn ghost" id="find-series">Find IPL series</button><select id="lg-series"></select></div>
      <h3>Teams (one per line, 2–12)</h3>
      <textarea id="lg-teams">Mumbai Mavericks\nChennai Chargers\nBengaluru Blasters\nKolkata Knights XI\nDelhi Dynamos\nHyderabad Hawks</textarea>
      <div class="row" style="margin-top:.6rem"><button class="btn" id="create">Create league</button></div>`}
    </div>
    ${lg ? `<div class="card"><h2>Activity</h2><ul>${lg.log.slice(-15).reverse().map(l => `<li>${esc(l)}</li>`).join('') || '<li class="muted">Nothing yet.</li>'}</ul></div>` : ''}`;
  },

  draft() {
    const lg = state.league, pick = L.currentPick(lg);
    const taken = L.rosteredIds(lg);
    const avail = filteredPlayers(p => !taken.has(p.id));
    const recent = lg.draft.picks.slice(-12).reverse();
    return `
    <div class="card">
      <h2>Snake draft</h2>
      ${pick ? `<p class="clock">On the clock: <b>${esc(teamName(pick.teamId))}</b> — round ${pick.round}, pick ${pick.overall} of ${lg.teams.length * lg.rules.squadSize}</p>
        <div class="row"><button class="btn ghost" id="auto-one">Auto-pick for this team</button><button class="btn ghost" id="auto-all">Auto-draft the rest</button></div>`
      : `<p class="ok">The draft is complete. Head to <b>My Team</b> to set your lineup.</p>`}
      <p class="muted">Draft order: ${lg.draft.order.map(teamName).map(esc).join(' → ')} (reverses each round)</p>
    </div>
    <div class="grid2">
      <div class="card">${filterBar()}<div class="scroll">${playerTable(avail, p => pick ? `<button class="btn small" data-draft="${p.id}">Draft</button>` : '')}</div></div>
      <div class="card"><h2>Recent picks</h2><table>${recent.map(r => `<tr><td>${r.overall}</td><td>${esc(teamName(r.teamId))}</td><td>${esc(P(r.playerId).name)} ${roleTag(P(r.playerId))}</td></tr>`).join('') || '<tr><td class="muted">No picks yet.</td></tr>'}</table>
        <h3>${esc(myTeam().name)}'s squad (${myTeam().roster.length}/${lg.rules.squadSize})</h3>${squadSummary(myTeam())}</div>
    </div>`;
  },

  team() {
    const lg = state.league, t = myTeam(), wk = ui.week;
    if (!lg.draft.done) return `<div class="card"><p>Finish the draft first.</p></div>`;
    const lu = L.getLineup(lg, t.id, wk, state.players);
    const locked = L.isLocked(lg, wk, now());
    const squad = t.roster.map(P);
    const errs = validateLineup(lu, squad, lg.rules);
    const score = L.weekScore(lg, t.id, wk, state.players);
    return `
    <div class="card">
      <div class="row"><h2 style="margin:0">${esc(t.name)}</h2>${weekPicker()}
        <span class="${locked ? 'muted' : ''}">${locked ? '🔒 Locked (first match has started)' : 'Editable until the week\'s first match'}</span></div>
      <p>Week ${wk} points so far: <b>${score.total}</b></p>
      ${errs.length ? `<ul class="errors">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '<p class="ok">Lineup is legal.</p>'}
      <table><thead><tr><th>XI</th><th>C</th><th>VC</th><th>Player</th><th>IPL team</th><th class="num">Week pts</th><th class="num">Season pts</th></tr></thead><tbody>
      ${squad.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role)).map(p => `<tr>
        <td><input type="checkbox" data-xi="${p.id}" ${lu.starters.includes(p.id) ? 'checked' : ''} ${locked ? 'disabled' : ''}></td>
        <td><input type="radio" name="cap" value="${p.id}" ${lu.captain === p.id ? 'checked' : ''} ${locked ? 'disabled' : ''}></td>
        <td><input type="radio" name="vc" value="${p.id}" ${lu.viceCaptain === p.id ? 'checked' : ''} ${locked ? 'disabled' : ''}></td>
        <td>${esc(p.name)} ${roleTag(p)}</td><td>${esc(p.iplTeam)}</td>
        <td class="num">${(score.perPlayer[p.id] ?? 0).toFixed(1)}</td><td class="num">${seasonPoints(p.id)}</td></tr>`).join('')}
      </tbody></table>
      ${locked ? '' : '<div class="row" style="margin-top:.6rem"><button class="btn" id="save-lineup">Save lineup</button></div>'}
      <p class="muted">XI: ${lg.rules.xiSize} players · ${ROLES.map(r => `${r} ${lg.rules.xiRoles[r].min}–${lg.rules.xiRoles[r].max}`).join(' · ')} · max ${lg.rules.maxOverseasXI} overseas · captain ×${lg.rules.captainMultiplier}, vice-captain ×${lg.rules.viceCaptainMultiplier}</p>
    </div>`;
  },

  matchups() {
    const lg = state.league, wk = ui.week;
    const w = lg.weeks.find(x => x.n === wk);
    const scored = w ? w.matchIds.filter(id => lg.matchScores[id]).length : 0;
    const rows = L.weekLeaderboard(lg, wk, state.players);
    return `
    <div class="card"><div class="row"><h2 style="margin:0">Week ${wk}</h2>${weekPicker()}
      <button class="btn ghost" id="refresh">Refresh scores</button></div>
      <p class="muted">${w ? `${w.start} → ${w.end} · ${w.matchIds.length} IPL matches · ${scored} scored` : 'No fixtures.'}${isRegular(wk) ? '' : ' · Outside the regular season (does not count)'}</p>
      <table><thead><tr><th>#</th><th>Team</th><th class="num">Week ${wk} points</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}${r.teamId === myTeam().id ? ' <span class="muted">(you)</span>' : ''}</td><td class="num">${r.total.toFixed(1)}</td></tr>`).join('')}
      </tbody></table></div>`;
  },

  standings() {
    const lg = state.league;
    const rows = L.standings(lg, state.players);
    const weeks = L.seasonWeeks(lg);
    const done = L.seasonComplete(lg, now());
    return `<div class="card"><h2>Season leaderboard</h2>
      <p class="muted">Points-based: highest total across the ${weeks.length} regular-season weeks wins. ${done ? `<b class="win">Season complete — ${esc(rows[0]?.name)} wins!</b>` : ''}</p>
      <div class="scroll"><table><thead><tr><th>#</th><th>Team</th><th class="num">Total</th>${weeks.map(w => `<th class="num">W${w.n}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}${i === 0 && r.total > 0 ? ' 🏆' : ''}</td><td>${esc(r.name)}</td><td class="num"><b>${r.total.toFixed(1)}</b></td>${r.byWeek.map(v => `<td class="num">${v ? v.toFixed(1) : '–'}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
      ${rows.length > 1 ? `<p class="muted">Gap from 1st to 2nd: ${(rows[0].total - rows[1].total).toFixed(1)} pts.</p>` : ''}</div>`;
  },

  players() {
    const lg = state.league, taken = L.rosteredIds(lg), t = myTeam();
    const list = filteredPlayers(() => true);
    const owner = id => lg.teams.find(x => x.roster.includes(id));
    const wk = currentWeek();
    return `<div class="card"><h2>Player pool</h2>
      <p class="muted">Free agents can be added (with a drop if your squad is full). ${esc(t.name)} has used ${t.transfers[wk] || 0}/${lg.rules.maxTransfersPerWeek} transfers in week ${wk}.</p>
      ${lg.draft.done ? `<label>Drop when adding: <select id="drop">${['<option value="">(none)</option>', ...t.roster.map(id => `<option value="${id}">${esc(P(id).name)} (${P(id).role})</option>`)].join('')}</select></label>` : ''}
      ${filterBar()}<div class="scroll">${playerTable(list, p => taken.has(p.id) ? `<span class="muted">${esc(owner(p.id).name)}</span>` : lg.draft.done ? `<button class="btn small" data-add="${p.id}">Add</button>` : '<span class="muted">Available</span>')}</div></div>`;
  },

  trades() {
    const lg = state.league, me = myTeam();
    const others = lg.teams.filter(t => t.id !== me.id);
    const partner = lg.teams.find(t => t.id === ui.partner) || others[0];
    const pending = lg.trades.filter(x => x.status === 'pending');
    const fmt = ids => ids.map(id => esc(P(id).name)).join(', ');
    return `<div class="card"><h2>Propose a trade</h2>
      <p class="muted">${lg.rules.tradeDeadlineWeek ? `Trade deadline: end of week ${lg.rules.tradeDeadlineWeek}.` : 'No trade deadline.'} Both squads must stay legal.</p>
      <label>Trade with <select id="partner">${others.map(t => `<option value="${t.id}" ${t.id === partner.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <div class="grid2" style="margin-top:.6rem">
        <div><h3>You give</h3>${me.roster.map(id => `<label style="display:block"><input type="checkbox" data-give="${id}"> ${esc(P(id).name)} ${roleTag(P(id))}</label>`).join('')}</div>
        <div><h3>You get</h3>${partner.roster.map(id => `<label style="display:block"><input type="checkbox" data-get="${id}"> ${esc(P(id).name)} ${roleTag(P(id))}</label>`).join('')}</div>
      </div><div class="row" style="margin-top:.6rem"><button class="btn" id="propose">Propose trade</button></div></div>
      <div class="card"><h2>Pending trades</h2>${pending.length ? pending.map(x => `<p>${esc(teamName(x.fromTeam))} gives <b>${fmt(x.give)}</b> to ${esc(teamName(x.toTeam))} for <b>${fmt(x.get)}</b>
        ${x.toTeam === me.id ? `<button class="btn small" data-accept="${x.id}">Accept</button> <button class="btn small ghost" data-reject="${x.id}">Reject</button>` : '<span class="muted">(waiting on the other manager — switch "Managing" to respond)</span>'}</p>`).join('') : '<p class="muted">None.</p>'}</div>`;
  },

  settings() {
    const lg = state.league;
    return `<div class="card"><h2>Data source</h2>
      <div class="row"><label>Mode <select id="set-mode"><option value="demo" ${state.settings.dataMode === 'demo' ? 'selected' : ''}>Demo</option><option value="live" ${state.settings.dataMode === 'live' ? 'selected' : ''}>Live (local proxy)</option></select></label>
      <label>Proxy base URL <input id="set-base" size="44" value="${esc(state.settings.apiBase)}"></label><button class="btn ghost" id="check-proxy">Check proxy</button></div>
      <p class="muted">The API key lives only on the proxy (env var <code>CRICKETDATA_API_KEY</code> or <code>config.local.json</code>). This page never asks for it or stores it. On GitHub Pages, point this at your Cloudflare Worker, e.g. <code>https://ipl-fantasy-proxy.&lt;you&gt;.workers.dev/api</code>.</p></div>
      <div class="card"><h2>Squad rules</h2><p class="muted">Defaults follow CricBattle's private-league squad shape; edit as JSON.${lg ? ' Changes apply to this league.' : ''}</p>
      <textarea id="set-rules">${esc(JSON.stringify(lg?.rules || mergeRules(), null, 2))}</textarea>
      <h2>Points</h2>
      <div class="row"><label>Points source <select id="set-source">
        <option value="app" ${state.settings.pointsSource !== 'cricketdata' ? 'selected' : ''}>This app's points table (from match_scorecard)</option>
        <option value="cricketdata" ${state.settings.pointsSource === 'cricketdata' ? 'selected' : ''}>CricketData match_points (your member-area ruleset)</option></select></label>
        <label>Ruleset ID <input id="set-ruleset" type="number" min="0" style="width:6em" value="${Number(state.settings.ruleset) || 0}"></label></div>
      <p class="muted">Both are CricketData <b>Fantasy APIs</b>, which need a paid plan (the free plan has a usage penalty). Ruleset 0 = CricketData's default rules. The table below is used only with "This app's points table".</p>
      <textarea id="set-points">${esc(JSON.stringify(state.settings.points, null, 2))}</textarea>
      <div class="row" style="margin-top:.6rem"><button class="btn" id="save-settings">Save settings</button></div></div>
      <div class="card"><h2>Backup</h2><div class="row"><button class="btn ghost" id="export">Export league JSON</button>
      <label class="btn ghost" style="cursor:pointer">Import <input type="file" id="import" accept=".json" hidden></label>
      <button class="btn ghost" id="reset" style="border-color:var(--bad);color:var(--bad)">Delete league</button></div></div>`;
  },
};

function isRegular(n) { const c = state.league.rules.regularSeasonWeeks; return !c || n <= c; }
function weekPicker() {
  const n = Math.max(state.league.weeks.length, 1);
  return `<select id="week">${Array.from({ length: n }, (_, i) => `<option value="${i + 1}" ${i + 1 === ui.week ? 'selected' : ''}>Week ${i + 1}${isRegular(i + 1) ? '' : ' (not counted)'}</option>`).join('')}</select>`;
}
function filterBar() {
  const teams = [...new Set(Object.values(state.players).map(p => p.iplTeam))].sort();
  const f = ui.filter;
  return `<div class="row" style="margin-bottom:.5rem"><input id="f-q" placeholder="Search players" value="${esc(f.q)}">
    <select id="f-role"><option value="">All roles</option>${ROLES.map(r => `<option ${f.role === r ? 'selected' : ''} value="${r}">${ROLE_LABELS[r]}</option>`).join('')}</select>
    <select id="f-team"><option value="">All IPL teams</option>${teams.map(t => `<option ${f.team === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
}
function filteredPlayers(pred) {
  const f = ui.filter, q = f.q.toLowerCase();
  return Object.values(state.players).filter(p => pred(p) && (!q || p.name.toLowerCase().includes(q)) && (!f.role || p.role === f.role) && (!f.team || p.iplTeam === f.team))
    .sort((a, b) => seasonPoints(b.id) - seasonPoints(a.id) || (b.rating || 0) - (a.rating || 0) || a.name.localeCompare(b.name));
}
function playerTable(list, action) {
  return `<table><thead><tr><th>Player</th><th>IPL team</th><th class="num">Pts</th><th></th></tr></thead><tbody>
    ${list.slice(0, 300).map(p => `<tr><td>${esc(p.name)} ${roleTag(p)}</td><td>${esc(p.iplTeam)}</td><td class="num">${seasonPoints(p.id)}</td><td>${action(p)}</td></tr>`).join('')}</tbody></table>`;
}
function squadSummary(t) {
  const sq = t.roster.map(P);
  const counts = ROLES.map(r => `${r} ${sq.filter(p => p.role === r).length}`).join(' · ');
  const errs = validateSquad(sq, state.league.rules, { complete: state.league.draft.done });
  return `<p class="muted">${counts} · overseas ${sq.filter(p => p.overseas).length}</p>${errs.length && state.league.draft.done ? `<ul class="errors">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
    <ul>${sq.map(p => `<li>${esc(p.name)} ${roleTag(p)}</li>`).join('')}</ul>`;
}

// ---------------- Events ----------------
const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
const onAll = (attr, fn) => document.querySelectorAll(`[${attr}]`).forEach(el => el.addEventListener('click', () => fn(el.getAttribute(attr))));
function bindFilters() {
  on('#f-q', 'input', e => { ui.filter.q = e.target.value; const pos = e.target.selectionStart; render(); const el = $('#f-q'); el.focus(); el.setSelectionRange(pos, pos); });
  on('#f-role', 'change', e => { ui.filter.role = e.target.value; render(); });
  on('#f-team', 'change', e => { ui.filter.team = e.target.value; render(); });
}
const bindWeek = () => on('#week', 'change', e => { ui.week = Number(e.target.value); render(); });

const BIND = {
  setup() {
    on('#lg-mode', 'change', e => { state.settings.dataMode = e.target.value; provider = getProvider(state.settings); save(); render(); });
    on('#find-series', 'click', async () => {
      try {
        const list = await provider.findSeries('Indian Premier League');
        $('#lg-series').innerHTML = list.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') || '<option value="">No series found</option>';
      } catch (e) { toast(`Could not load series: ${e.message}`); }
    });
    on('#create', 'click', async () => {
      const seriesId = $('#lg-series').value;
      if (!seriesId) return toast('Click "Find IPL series" and choose one first.');
      const names = $('#lg-teams').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (names.length < 2 || names.length > 12) return toast('Enter between 2 and 12 team names.');
      try {
        toast('Loading players and fixtures…');
        const matches = await provider.seriesMatches(seriesId);
        const players = await provider.seriesPlayers(seriesId, matches);
        if (!Object.keys(players).length) throw new Error('This series has no squads yet.');
        const league = L.createLeague({ name: $('#lg-name').value || 'IPL Fantasy League', teamNames: names, seriesId });
        const needed = names.length * league.rules.squadSize;
        if (Object.keys(players).length < needed) throw new Error(`Only ${Object.keys(players).length} players available; ${names.length} teams need ${needed}.`);
        L.setFixtures(league, matches);
        state = { ...state, league, players, matches };
        state.settings.myTeamId = league.teams[0].id;
        ui.week = null; tab = 'draft'; save(); render();
      } catch (e) { toast(e.message); }
    });
    on('#new-league', 'click', () => { if (confirm('Start over? The current league will be deleted from this browser (export it first if you want a copy).')) { state.league = null; save(); render(); } });
  },
  draft() {
    bindFilters();
    onAll('data-draft', id => act(() => L.draftPlayer(state.league, id, state.players)));
    on('#auto-one', 'click', () => act(() => L.autoPick(state.league, state.players, p => seasonPoints(p.id) + (p.rating || 0))));
    on('#auto-all', 'click', () => act(() => { while (L.currentPick(state.league)) L.autoPick(state.league, state.players, p => seasonPoints(p.id) + (p.rating || 0)); }));
  },
  team() {
    bindWeek();
    on('#save-lineup', 'click', () => act(() => {
      const starters = [...document.querySelectorAll('[data-xi]:checked')].map(e => e.dataset.xi);
      const captain = document.querySelector('input[name=cap]:checked')?.value;
      const viceCaptain = document.querySelector('input[name=vc]:checked')?.value;
      L.setLineup(state.league, myTeam().id, ui.week, { starters, captain, viceCaptain }, state.players, now());
      toast('Lineup saved.');
    }));
  },
  matchups() { bindWeek(); on('#refresh', 'click', refreshScores); },
  standings() {},
  players() {
    bindFilters();
    onAll('data-add', id => act(() => { L.addDrop(state.league, myTeam().id, id, $('#drop')?.value || null, state.players, currentWeek()); toast('Player added.'); }));
  },
  trades() {
    on('#partner', 'change', e => { ui.partner = e.target.value; render(); });
    on('#propose', 'click', () => act(() => {
      const give = [...document.querySelectorAll('[data-give]:checked')].map(e => e.dataset.give);
      const get = [...document.querySelectorAll('[data-get]:checked')].map(e => e.dataset.get);
      if (!give.length && !get.length) throw new Error('Select players to trade.');
      L.proposeTrade(state.league, myTeam().id, $('#partner').value, give, get);
      toast('Trade proposed.');
    }));
    onAll('data-accept', id => act(() => L.respondTrade(state.league, id, true, state.players, currentWeek())));
    onAll('data-reject', id => act(() => L.respondTrade(state.league, id, false, state.players, currentWeek())));
  },
  settings() {
    on('#check-proxy', 'click', async () => {
      const p = getProvider({ dataMode: 'live', apiBase: $('#set-base').value });
      const s = await p.status();
      toast(s.ok ? `Proxy reachable. API key ${s.keyConfigured ? 'configured' : 'NOT configured'}${s.quota ? ` · ${s.quota.hitsToday}/${s.quota.hitsLimit} hits today` : ''}.` : 'Proxy not reachable. Locally run "npm start"; on Pages set your Worker URL.');
    });
    on('#save-settings', 'click', () => act(() => {
      state.settings.dataMode = $('#set-mode').value;
      state.settings.apiBase = $('#set-base').value || '/api';
      state.settings.points = JSON.parse($('#set-points').value);
      state.settings.pointsSource = $('#set-source').value;
      state.settings.ruleset = Number($('#set-ruleset').value) || 0;
      if (state.league) state.league.rules = mergeRules(JSON.parse($('#set-rules').value));
      provider = getProvider(state.settings);
      toast('Settings saved.');
    }));
    on('#export', 'click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${(state.league?.name || 'league').replace(/\W+/g, '-')}.json` });
      a.click();
    });
    on('#import', 'change', async e => {
      try { const data = JSON.parse(await e.target.files[0].text()); if (!data.league) throw new Error('Not a league file.'); state = data; provider = getProvider(state.settings); save(); render(); toast('League imported.'); }
      catch (err) { toast(err.message); }
    });
    on('#reset', 'click', () => { if (confirm('Delete this league from this browser?')) { localStorage.removeItem(STORE); location.reload(); } });
  },
};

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
  for (const id of w.matchIds) {
    const m = meta[id];
    if (lg.matchScores[id]?._final) continue;
    if (m?.fantasyEnabled === false) continue; // not covered by CricketData's Fantasy API
    if (new Date((m?.dateTimeGMT || '') + 'Z') > now()) continue; // not started
    try {
      let scores, card = null;
      if (useCD) {
        scores = await provider.matchPoints(id, state.settings.ruleset);
      } else {
        card = await provider.scorecard(id);
        if (card?.scorecard?.length) scores = scoreMatch(card, { points: state.settings.points, roles });
      }
      if (!scores || !Object.keys(scores).length) continue;
      scores._final = isFinal(card, m);
      lg.matchScores[id] = scores;
      n++;
    } catch (e) { failed.push(`${m?.name || id}: ${e.message}`); }
  }
  save(); render();
  toast(failed.length ? `Updated ${n}; ${failed.length} failed (${failed[0]})` : `Updated ${n} match(es) using ${useCD ? 'CricketData match_points' : 'scorecards'}.`);
}

document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
$('#team-switch').addEventListener('change', e => { state.settings.myTeamId = e.target.value; save(); render(); });
render();
