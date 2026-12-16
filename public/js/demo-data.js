// Offline demo data: FICTIONAL players, teams and scorecards, generated from a
// fixed seed, shaped like CricketData.org responses so the whole pipeline
// (draft → lineups → scoring → standings) can be tried without an API key.

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const FIRST = ['Arjun', 'Kiran', 'Dev', 'Rohan', 'Sameer', 'Vikram', 'Nikhil', 'Pranav', 'Ishaan', 'Aditya', 'Rahul', 'Varun', 'Tanmay', 'Yash', 'Manav', 'Harsh', 'Kabir', 'Neel', 'Om', 'Ravi'];
const LAST = ['Rao', 'Sharma', 'Iyer', 'Menon', 'Patel', 'Reddy', 'Nair', 'Joshi', 'Kulkarni', 'Bose', 'Gill', 'Desai', 'Chawla', 'Kapoor', 'Verma', 'Pillai'];
const OS_FIRST = ['Liam', 'Mason', 'Lewis', 'Hugo', 'Tom', 'Jack', 'Noah', 'Ethan', 'Kane', 'Ryan', 'Sean', 'Dale', 'Owen', 'Finn'];
const OS_LAST = ['Walsh', 'Grant', 'Steyn', 'Marsh', 'Rossi', 'Hart', 'Fraser', 'Botha', 'Clarke', 'Mills', 'Dunn', 'Pereira', 'Khan', 'Holder'];
const OS_COUNTRY = ['Australia', 'England', 'South Africa', 'New Zealand', 'West Indies', 'Sri Lanka', 'Afghanistan'];
const TEAMS = [
  ['Demo Chargers', 'DCH'], ['Demo Kings', 'DKG'], ['Demo Titans', 'DTT'], ['Demo Royals', 'DRY'], ['Demo Strikers', 'DST'],
  ['Demo Falcons', 'DFL'], ['Demo Tuskers', 'DTK'], ['Demo Mavericks', 'DMV'], ['Demo Riders', 'DRD'], ['Demo Giants', 'DGT'],
];
// 24 per franchise so a full 12-team league (180 picks) can always be drafted legally.
const ROLE_PLAN = ['WK-Batsman', 'WK-Batsman', 'Batsman', 'Batsman', 'Batsman', 'Batsman', 'Batsman', 'Batting Allrounder', 'Bowling Allrounder', 'Batting Allrounder', 'Bowler', 'Bowler', 'Bowler', 'Bowler', 'Bowler', 'Bowler', 'Bowling Allrounder', 'Batsman', 'WK-Batsman', 'Batsman', 'Bowler', 'Bowler', 'Batting Allrounder', 'Bowler'];

function buildSquads() {
  const r = rng(2026);
  const used = new Set();
  const name = os => {
    for (;;) {
      const n = os ? `${OS_FIRST[Math.floor(r() * OS_FIRST.length)]} ${OS_LAST[Math.floor(r() * OS_LAST.length)]}`
        : `${FIRST[Math.floor(r() * FIRST.length)]} ${LAST[Math.floor(r() * LAST.length)]}`;
      if (!used.has(n)) { used.add(n); return n; }
    }
  };
  return TEAMS.map(([teamName, shortname], ti) => ({
    teamName, shortname,
    players: ROLE_PLAN.map((role, i) => {
      const os = i % 5 === 2 || i === 11 || i === 15;
      return { id: `demo-${ti}-${i}`, name: name(os), role, country: os ? OS_COUNTRY[Math.floor(r() * OS_COUNTRY.length)] : 'India', skill: 0.4 + r() * 0.6 };
    }),
  }));
}

function buildMatches(squads) {
  const matches = [];
  const start = Date.UTC(2027, 2, 22, 14, 0); // fictional season start (Monday 22 Mar 2027)
  let k = 0;
  for (let round = 0; round < 7; round++) {
    // each team plays roughly twice a week
    for (let g = 0; g < 10; g++) {
      const a = (g + round) % 10, b = (g + round + 1 + (round % 4)) % 10;
      if (a === b) continue;
      const t = new Date(start + (round * 7 + Math.floor(g * 0.7)) * 864e5);
      matches.push({ id: `demo-m${++k}`, name: `${squads[a].teamName} vs ${squads[b].teamName}`, teams: [a, b], dateTimeGMT: t.toISOString().slice(0, 19), status: '', fantasyEnabled: true });
    }
  }
  return matches;
}

function simulateScorecard(match, squads, now) {
  const r = rng(Number(match.id.replace(/\D/g, '')) * 7919);
  const played = new Date(match.dateTimeGMT + 'Z') <= now;
  if (!played) return null;
  const ref = p => ({ id: p.id, name: p.name });
  const innings = match.teams.map((bat, ii) => {
    const bowlTeam = squads[match.teams[1 - ii]];
    const batters = squads[bat].players.slice(0, 11);
    const bowlers = bowlTeam.players.filter(p => /Bowl|Allrounder/.test(p.role)).slice(0, 5);
    const keeper = bowlTeam.players.find(p => p.role.startsWith('WK'));
    const fielders = bowlTeam.players.slice(0, 11);
    const batting = [], catching = {};
    const bowlW = Object.fromEntries(bowlers.map(b => [b.id, 0]));
    let wickets = 0;
    for (const [i, p] of batters.entries()) {
      if (wickets >= 10 || i > 8 + Math.floor(r() * 3)) break;
      const balls = Math.floor(r() * 30 * p.skill) + 1;
      const runs = Math.floor(balls * (0.9 + r() * 0.8 * p.skill));
      const out = r() < 0.8 && i < 10;
      const bowler = bowlers[Math.floor(r() * bowlers.length)];
      let dismissal = 'not out';
      if (out) {
        wickets++; bowlW[bowler.id]++;
        const how = r();
        if (how < 0.55) { const c = how < 0.08 ? keeper : fielders[Math.floor(r() * fielders.length)]; dismissal = 'catch'; (catching[c.id] ||= { catcher: ref(c), catch: 0, stumped: 0, runout: 0 }).catch++; }
        else if (how < 0.75) dismissal = 'bowled';
        else if (how < 0.88) dismissal = 'lbw';
        else if (how < 0.93) { dismissal = 'stumped'; (catching[keeper.id] ||= { catcher: ref(keeper), catch: 0, stumped: 0, runout: 0 }).stumped++; }
        else { dismissal = 'runout'; const c = fielders[Math.floor(r() * fielders.length)]; (catching[c.id] ||= { catcher: ref(c), catch: 0, stumped: 0, runout: 0 }).runout++; }
      }
      batting.push({ batsman: ref(p), dismissal, bowler: out && dismissal !== 'runout' ? ref(bowler) : undefined, r: runs, b: balls, '4s': Math.floor(runs / 9), '6s': Math.floor(runs / 16), sr: +(runs / balls * 100).toFixed(1) });
    }
    const bowling = bowlers.map(b => {
      const o = 4 - (r() < 0.3 ? 1 : 0);
      const rr = Math.floor(o * (6 + r() * 6 - b.skill * 3));
      return { bowler: ref(b), o, m: r() < 0.08 ? 1 : 0, r: rr, w: bowlW[b.id], eco: +(rr / o).toFixed(2) };
    });
    return { inning: `${squads[bat].teamName} Inning 1`, batting, bowling, catching: Object.values(catching) };
  });
  return { id: match.id, name: match.name, matchEnded: true, scorecard: innings };
}

let cache;
export function demoProvider(now = new Date('2027-04-20T00:00:00Z')) {
  cache ||= (() => { const squads = buildSquads(); return { squads, matches: buildMatches(squads) }; })();
  const { squads, matches } = cache;
  return {
    mode: 'demo',
    now,
    async findSeries() { return [{ id: 'demo-series', name: 'Demo Premier League 2027 (fictional data)', startDate: '2027-03-22' }]; },
    async seriesMatches() { return matches.map(({ teams, ...m }) => m); },
    async seriesPlayers() {
      const { playersFromSquads } = await import('./api.js');
      const players = playersFromSquads(squads);
      for (const t of squads) for (const p of t.players) players[p.id].rating = Math.round(p.skill * 100);
      return players;
    },
    async scorecard(id) { return simulateScorecard(matches.find(m => m.id === id), squads, now); },
    // Stand-in for CricketData's match_points (which uses your member-area ruleset).
    async matchPoints(id) {
      const card = simulateScorecard(matches.find(m => m.id === id), squads, now);
      if (!card) return null;
      const { scoreMatch } = await import('./scoring.js');
      return scoreMatch(card);
    },
    async status() { return { ok: true, mode: 'demo' }; },
  };
}
