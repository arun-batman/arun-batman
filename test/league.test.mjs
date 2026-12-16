import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLineup, validateSquad, canAdd, autoLineup, DEFAULT_RULES } from '../public/js/rules.js';
import { scoreMatch, oversToBalls, lineupPoints } from '../public/js/scoring.js';
import * as L from '../public/js/league.js';
import { demoProvider } from '../public/js/demo-data.js';
import { normaliseRole } from '../public/js/api.js';

const mk = (id, role, extra = {}) => ({ id, name: id, role, iplTeam: extra.iplTeam || `T${id.length % 5}`, overseas: !!extra.overseas, rating: extra.rating || 0 });

test('role normalisation from CricketData role strings', () => {
  assert.equal(normaliseRole('WK-Batsman'), 'WK');
  assert.equal(normaliseRole('Batting Allrounder'), 'AR');
  assert.equal(normaliseRole('Bowling Allrounder'), 'AR');
  assert.equal(normaliseRole('Bowler'), 'BOWL');
  assert.equal(normaliseRole('Batsman'), 'BAT');
});

test('lineup validation enforces XI size, roles, overseas cap and C/VC', () => {
  const squad = [
    mk('wk1', 'WK'), mk('b1', 'BAT'), mk('b2', 'BAT'), mk('b3', 'BAT'), mk('b4', 'BAT'),
    mk('a1', 'AR'), mk('a2', 'AR'), mk('w1', 'BOWL'), mk('w2', 'BOWL'), mk('w3', 'BOWL'), mk('w4', 'BOWL'),
    mk('o1', 'BAT', { overseas: true }), mk('o2', 'BOWL', { overseas: true }), mk('o3', 'AR', { overseas: true }),
    mk('o4', 'BAT', { overseas: true }), mk('o5', 'BOWL', { overseas: true }),
  ];
  const ok = { starters: ['wk1', 'b1', 'b2', 'b3', 'b4', 'a1', 'a2', 'w1', 'w2', 'w3', 'w4'], captain: 'b1', viceCaptain: 'w1' };
  assert.deepEqual(validateLineup(ok, squad), []);
  const noWk = { ...ok, starters: ['o1', ...ok.starters.slice(1)] };
  assert.ok(validateLineup(noWk, squad).some(e => /Wicket-keeper/.test(e)));
  const tooManyOs = { ...ok, starters: ['wk1', 'b1', 'b2', 'o1', 'o4', 'a1', 'o3', 'w1', 'w2', 'o2', 'o5'] };
  assert.ok(validateLineup(tooManyOs, squad).some(e => /overseas/.test(e)));
  assert.ok(validateLineup({ ...ok, viceCaptain: 'b1' }, squad).some(e => /different/.test(e)));
  const auto = autoLineup(squad, DEFAULT_RULES, p => (p.overseas ? 100 : 1));
  assert.deepEqual(validateLineup(auto, squad), []);
});

test('squad validation and draft feasibility', () => {
  const four = [mk('wa', 'WK'), mk('wb', 'WK'), mk('wc', 'WK'), mk('wd', 'WK')];
  assert.ok(canAdd(four, mk('we', 'WK')).length > 0, 'WK cap');
  // 11 bats would leave too few slots for 1 WK + 2 AR + 4 BOWL in a 15 squad
  const bats = Array.from({ length: 8 }, (_, i) => mk(`bat${i}`, 'BAT'));
  assert.ok(canAdd(bats, mk('bat9', 'BAT')).length > 0);
  const sameTeam = Array.from({ length: 7 }, (_, i) => mk(`s${i}`, ['BAT', 'BOWL', 'AR', 'WK'][i % 4], { iplTeam: 'MI' }));
  assert.ok(canAdd(sameTeam, mk('s8', 'BOWL', { iplTeam: 'MI' })).some(e => /MI/.test(e)));
  assert.ok(validateSquad(sameTeam).some(e => /needs 15/.test(e)));
});

test('scoring from a CricketData-shaped scorecard', () => {
  assert.equal(oversToBalls('3.4'), 22);
  const card = { matchEnded: true, scorecard: [{
    batting: [
      { batsman: { id: 'A', name: 'A' }, dismissal: 'catch', bowler: { id: 'X' }, r: 52, b: 30, '4s': 4, '6s': 2 },
      { batsman: { id: 'B', name: 'B' }, dismissal: 'bowled', bowler: { id: 'X' }, r: 0, b: 2, '4s': 0, '6s': 0 },
      { batsman: { id: 'C', name: 'C' }, dismissal: 'lbw', bowler: { id: 'X' }, r: 0, b: 1 },
    ],
    bowling: [{ bowler: { id: 'X', name: 'X' }, o: 4, m: 1, r: 18, w: 3 }],
    catching: [{ catcher: { id: 'F', name: 'F' }, catch: 1, stumped: 0, runout: 1 }],
  }] };
  const s = scoreMatch(card, { roles: { C: 'BOWL' } });
  // A: 52 runs + 4 fours + 2*2 sixes + 8 fifty + SR 173 → 6 + 4 XI = 78
  assert.equal(s.A.points, 52 + 4 + 4 + 8 + 6 + 4);
  assert.equal(s.B.points, -2 + 4);       // duck + XI
  assert.equal(s.C.points, 4);            // bowler: no duck penalty
  // X: 3*25 wkts + 12 maiden + 2*8 lbw/bowled + economy 4.5 → 6 + 3-wkt bonus 4 + XI 4
  assert.equal(s.X.points, 75 + 12 + 16 + 6 + 4 + 4);
  assert.equal(s.F.points, 8 + 9 + 4);
  const lp = lineupPoints({ starters: ['A', 'X'], captain: 'A', viceCaptain: 'X' }, [s], DEFAULT_RULES);
  assert.equal(lp.total, s.A.points * 2 + s.X.points * 1.5);
});

test('full points-based season in demo mode', async () => {
  const prov = demoProvider();
  const [series] = await prov.findSeries();
  const players = await prov.seriesPlayers(series.id);
  const matches = await prov.seriesMatches(series.id);
  const league = L.createLeague({ name: 'Test', teamNames: ['A', 'B', 'C', 'D', 'E', 'F'] });
  L.setFixtures(league, matches);
  assert.ok(league.weeks.length >= 5);
  assert.equal(league.schedule, undefined, 'no head-to-head schedule');

  // snake order
  const first = L.currentPick(league).teamId;
  for (let i = 0; i < 6; i++) L.autoPick(league, players, p => p.rating);
  assert.equal(L.currentPick(league).teamId, league.draft.order[5]);
  while (L.currentPick(league)) L.autoPick(league, players, p => p.rating);
  assert.ok(league.draft.done);
  assert.equal(league.draft.picks[0].teamId, first);
  for (const t of league.teams) assert.deepEqual(validateSquad(t.roster.map(id => players[id]), league.rules), [], t.name);

  // lineups default to a legal auto XI
  for (const t of league.teams) {
    const lu = L.getLineup(league, t.id, 1, players);
    assert.deepEqual(validateLineup(lu, t.roster.map(id => players[id]), league.rules), []);
  }

  // score every played match
  const roles = Object.fromEntries(Object.values(players).map(p => [p.id, p.role]));
  for (const m of matches) {
    const card = await prov.scorecard(m.id);
    if (card) league.matchScores[m.id] = Object.assign(scoreMatch(card, { roles }), { _final: true });
  }
  const table = L.standings(league, players);
  assert.equal(table.length, 6);
  for (let i = 1; i < table.length; i++) assert.ok(table[i - 1].total >= table[i].total);
  const sum = table[0].byWeek.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - table[0].total) < 0.5);
  assert.ok(table[0].total > 0);

  // lineups lock once the week's first match starts
  assert.throws(() => L.setLineup(league, 't1', 1, L.getLineup(league, 't1', 1, players), players, new Date('2027-12-31')), /locked/);
});

test('free-agent add/drop respects transfer limits', async () => {
  const prov = demoProvider();
  const players = await prov.seriesPlayers('demo-series');
  const league = L.createLeague({ name: 'T', teamNames: ['A', 'B'] });
  while (L.currentPick(league)) L.autoPick(league, players, p => p.rating);
  const team = league.teams[0];
  const taken = L.rosteredIds(league);
  const drop = team.roster.find(id => players[id].role === 'BAT');
  const add = Object.values(players).find(p => !taken.has(p.id) && p.role === 'BAT' && players[drop].iplTeam === p.iplTeam);
  L.addDrop(league, team.id, add.id, drop, players, 1);
  assert.ok(team.roster.includes(add.id) && !team.roster.includes(drop));
  league.rules.maxTransfersPerWeek = 1;
  assert.throws(() => L.addDrop(league, team.id, drop, add.id, players, 1), /Transfer limit/);
});

test('auto lineup uses form from earlier weeks only', () => {
  const players = {};
  const roles = ['WK', 'BAT', 'BAT', 'BAT', 'BAT', 'BAT', 'AR', 'AR', 'BOWL', 'BOWL', 'BOWL', 'BOWL', 'BOWL', 'BAT', 'AR'];
  roles.forEach((r, i) => { players[`p${i}`] = { id: `p${i}`, name: `p${i}`, role: r, iplTeam: `T${i % 4}`, overseas: false, rating: 0 }; });
  const league = L.createLeague({ name: 'F', teamNames: ['A', 'B'] });
  league.teams[0].roster = Object.keys(players);
  league.weeks = [{ n: 1, start: '2026-01-05', end: '2026-01-12', lockAt: '2026-01-05T00:00:00Z', matchIds: ['m1'] },
                  { n: 2, start: '2026-01-12', end: '2026-01-19', lockAt: '2026-01-12T00:00:00Z', matchIds: ['m2'] }];
  league.matchScores.m1 = { p13: { points: 300 } };   // bench bat in form in week 1
  league.matchScores.m2 = { p14: { points: 500 } };   // week-2 points must not influence week 2
  const wk2 = L.getLineup(league, 't1', 2, players);
  assert.ok(wk2.starters.includes('p13'));
  assert.equal(wk2.captain, 'p13');
  const wk1 = L.getLineup(league, 't1', 1, players);
  assert.notEqual(wk1.captain, 'p13', 'no hindsight in week 1');
});

test('league size is capped at 12 teams', async () => {
  const names = n => Array.from({ length: n }, (_, i) => `Team ${i + 1}`);
  assert.throws(() => L.createLeague({ name: 'x', teamNames: names(13) }), /at most 12/);
  assert.throws(() => L.createLeague({ name: 'x', teamNames: names(1) }), /at least 2/);
  assert.throws(() => L.createLeague({ name: 'x', teamNames: ['A', 'a'] }), /unique/);
  const lg = L.createLeague({ name: 'x', teamNames: names(12) });
  assert.equal(lg.teams.length, 12);
  // A full 12-team demo draft completes legally
  const players = await demoProvider().seriesPlayers('demo-series');
  while (L.currentPick(lg)) L.autoPick(lg, players, p => p.rating);
  assert.ok(lg.draft.done);
  for (const t of lg.teams) assert.deepEqual(validateSquad(t.roster.map(id => players[id]), lg.rules), []);
});
