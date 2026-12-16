// Fixtures below are trimmed from the response samples published at
// https://cricketdata.org/how-to-use-fantasy-cricket-api.aspx (keys removed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreMatch } from '../public/js/scoring.js';
import { pointsFromMatchPoints, playersFromSquads, getProvider } from '../public/js/api.js';

const SCORECARD = { id: '0b12f428', name: 'Sunrisers Hyderabad vs Kolkata Knight Riders, 25th Match', status: 'Sunrisers Hyderabad won by 7 wkts', matchWinner: 'Sunrisers Hyderabad',
  scorecard: [{
    batting: [{ batsman: { id: 'c3236037', name: 'Venkatesh Iyer' }, dismissal: 'bowled', bowler: { id: 'd8826d0d', name: 'T Natarajan' }, 'dismissal-text': 'b T Natarajan', r: 6, b: 13, '4s': 1, '6s': 0, sr: 46.15 }],
    bowling: [{ bowler: { id: '3f3ecf51', name: 'Bhuvneshwar Kumar' }, o: 4, m: 0, r: 37, w: 1, nb: 0, wd: 1, eco: 9.2 }],
    catching: [{ stumped: 0, runout: 0, catch: 2, catcher: { id: '4e8ab9cd', name: 'Nicholas Pooran' } }],
    extras: { r: 9 }, totals: { R: 175, O: 20, W: 8, RR: 8.75 }, inning: 'Kolkata Knight Riders Inning 1',
  }] };

const POINTS = { innings: [
  { inning: 'KKR Inning 1', batting: [{ id: 'c3236037', name: 'Venkatesh Iyer', points: 9 }], bowling: [{ id: '3f3ecf51', name: 'Bhuvneshwar Kumar', points: 2 }], catching: [{ id: '4e8ab9cd', name: 'Nicholas Pooran', points: 19 }] },
  { inning: 'SRH Inning 1', batting: [{ id: '83fe6ab6', name: 'Abhishek Sharma', points: -3 }], bowling: [{ id: '1985ba7d', name: 'Umesh Yadav', points: -2 }], catching: [{ id: 'c3236037', name: 'Venkatesh Iyer', points: 8 }] },
], totals: [{ id: 'c3236037', name: 'Venkatesh Iyer', points: 17 }, { id: '4e8ab9cd', name: 'Nicholas Pooran', points: 19 }] };

const SQUAD = [
  { teamName: 'Kolkata Knight Riders', players: [{ id: 'd0d5f87d', name: 'Aman Hakim Khan', role: 'Batsman', country: 'India' }] },
  { teamName: 'Sunrisers Hyderabad', players: [{ id: '9e6fa482', name: 'Glenn Phillips', role: 'WK-Batsman', country: 'New Zealand' }] },
];

test('documented match_scorecard sample scores as expected', () => {
  const s = scoreMatch(SCORECARD);
  assert.equal(s.c3236037.points, 6 + 1 - 6 + 4);   // runs + four + SR<50 + XI
  assert.equal(s.d8826d0d.points, 8);                // bowled bonus to Natarajan
  assert.equal(s['3f3ecf51'].points, 25 + 4);        // wicket + XI (economy 9.25: no band)
  assert.equal(s['4e8ab9cd'].points, 16 + 4);        // 2 catches + XI
});

test('documented match_points sample: totals are authoritative, breakdown kept', () => {
  const p = pointsFromMatchPoints(POINTS);
  assert.equal(p.c3236037.points, 17);
  assert.deepEqual(p.c3236037.breakdown, { batting: 9, fielding: 8 });
  assert.equal(p['4e8ab9cd'].points, 19);
  assert.equal(p['83fe6ab6'].points, 0, 'not in totals → 0');
  const noTotals = pointsFromMatchPoints({ innings: POINTS.innings });
  assert.equal(noTotals.c3236037.points, 17);
});

test('documented match_squad sample maps roles and overseas', () => {
  const players = playersFromSquads(SQUAD);
  assert.equal(players['9e6fa482'].role, 'WK');
  assert.equal(players['9e6fa482'].overseas, true);
  assert.equal(players.d0d5f87d.iplTeam, 'Kolkata Knight Riders');
});

test('player pool falls back to match_squad when series_squad is unavailable', async () => {
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(url);
    const body = url.includes('/series_squad') ? { status: 'failure', reason: 'coming soon' }
      : url.includes('/match_squad') ? { status: 'success', data: SQUAD } : { status: 'failure' };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const prov = getProvider({ dataMode: 'live', apiBase: 'https://proxy.test/api' });
  const matches = [
    { id: 'm0', teams: ['Kolkata Knight Riders', 'Sunrisers Hyderabad'], fantasyEnabled: false },
    { id: 'm1', teams: ['Kolkata Knight Riders', 'Sunrisers Hyderabad'], fantasyEnabled: true },
    { id: 'm2', teams: ['Sunrisers Hyderabad', 'Kolkata Knight Riders'], fantasyEnabled: true },
  ];
  const players = await prov.seriesPlayers('s1', matches);
  assert.equal(Object.keys(players).length, 2);
  assert.deepEqual(calls.map(u => new URL(u).pathname + new URL(u).search), ['/api/series_squad?id=s1', '/api/match_squad?id=m1'], 'skips non-fantasy matches and stops once all teams are covered');
});
