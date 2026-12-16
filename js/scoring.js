// Fantasy points from a CricketData.org (cricapi v1) `match_scorecard` response.
// The points table is a T20 default and is editable in Settings.

export const DEFAULT_POINTS = {
  playingXI: 4,
  // Batting
  run: 1,
  boundaryBonus: 1,
  sixBonus: 2,
  thirtyBonus: 4,
  halfCenturyBonus: 8,
  centuryBonus: 16,
  duck: -2, // not applied to pure bowlers
  // Bowling
  wicket: 25,
  lbwBowledBonus: 8,
  threeWicketBonus: 4,
  fourWicketBonus: 8,
  fiveWicketBonus: 16,
  maiden: 12,
  // Fielding
  catch: 8,
  threeCatchBonus: 4,
  stumping: 12,
  runOut: 9,
  // Economy rate (min 2 overs)
  economy: [
    { max: 5, pts: 6 }, { max: 6, pts: 4 }, { max: 7, pts: 2 },
    { min: 10, max: 11, pts: -2 }, { min: 11, max: 12, pts: -4 }, { min: 12, pts: -6 },
  ],
  // Strike rate (min 10 balls, not for bowlers)
  strikeRate: [
    { min: 170, pts: 6 }, { min: 150, max: 170, pts: 4 }, { min: 130, max: 150, pts: 2 },
    { min: 60, max: 70, pts: -2 }, { min: 50, max: 60, pts: -4 }, { max: 50, pts: -6 },
  ],
};

const num = v => (v === undefined || v === null || v === '' ? 0 : Number(v) || 0);

// Cricket overs like 3.4 mean 3 overs + 4 balls.
export function oversToBalls(o) {
  const [whole, part = '0'] = String(o ?? 0).split('.');
  return num(whole) * 6 + num(part);
}

function band(bands, value) {
  for (const b of bands) {
    const okMin = b.min === undefined || value >= b.min;
    const okMax = b.max === undefined || value < b.max;
    if (okMin && okMax) return b.pts;
  }
  return 0;
}

function entry(map, ref) {
  const id = ref?.id || ref?.name;
  if (!id) return null;
  if (!map[id]) map[id] = { id, name: ref.name || id, points: 0, breakdown: {} };
  return map[id];
}
function add(e, key, pts) {
  if (!e || !pts) return;
  e.points += pts;
  e.breakdown[key] = (e.breakdown[key] || 0) + pts;
}

/**
 * @param {object} scorecard  the `data` object of /match_scorecard
 * @param {object} opts.roles map playerId -> role, so ducks/SR skip bowlers
 * @returns {Record<string,{id,name,points,breakdown}>}
 */
export function scoreMatch(scorecard, { points = DEFAULT_POINTS, roles = {} } = {}) {
  const out = {};
  const innings = scorecard?.scorecard || [];
  const appeared = new Set();
  const catches = {};
  const wicketsBy = {};

  for (const inn of innings) {
    for (const b of inn.batting || []) {
      const e = entry(out, b.batsman);
      if (!e) continue;
      appeared.add(e.id);
      const r = num(b.r), balls = num(b.b), fours = num(b['4s']), sixes = num(b['6s']);
      add(e, 'runs', r * points.run);
      add(e, 'fours', fours * points.boundaryBonus);
      add(e, 'sixes', sixes * points.sixBonus);
      if (r >= 100) add(e, 'milestone', points.centuryBonus);
      else if (r >= 50) add(e, 'milestone', points.halfCenturyBonus);
      else if (r >= 30) add(e, 'milestone', points.thirtyBonus);
      const out_ = String(b.dismissal || b['dismissal-text'] || '').toLowerCase();
      const isOut = out_ && !out_.includes('not out') && out_ !== 'batting';
      if (r === 0 && isOut && roles[e.id] !== 'BOWL') add(e, 'duck', points.duck);
      if (balls >= 10 && roles[e.id] !== 'BOWL') add(e, 'strikeRate', band(points.strikeRate, (r / balls) * 100));

      // Bowled / LBW bonus goes to the bowler
      if (/^(lbw|bowled|b\b)/.test(out_) || out_ === 'lbw' || out_ === 'bowled') {
        add(entry(out, b.bowler), 'lbwBowled', points.lbwBowledBonus);
      }
    }
    for (const bw of inn.bowling || []) {
      const e = entry(out, bw.bowler);
      if (!e) continue;
      appeared.add(e.id);
      const w = num(bw.w), m = num(bw.m), r = num(bw.r), balls = oversToBalls(bw.o);
      wicketsBy[e.id] = (wicketsBy[e.id] || 0) + w;
      add(e, 'wickets', w * points.wicket);
      add(e, 'maidens', m * points.maiden);
      if (balls >= 12) add(e, 'economy', band(points.economy, r / (balls / 6)));
    }
    for (const c of inn.catching || []) {
      const e = entry(out, c.catcher);
      if (!e) continue;
      appeared.add(e.id);
      const ct = num(c.catch);
      catches[e.id] = (catches[e.id] || 0) + ct;
      add(e, 'catches', ct * points.catch);
      add(e, 'stumpings', num(c.stumped) * points.stumping);
      add(e, 'runOuts', num(c.runout) * points.runOut);
    }
  }
  for (const [id, w] of Object.entries(wicketsBy)) {
    if (w >= 5) add(out[id], 'haulBonus', points.fiveWicketBonus);
    else if (w >= 4) add(out[id], 'haulBonus', points.fourWicketBonus);
    else if (w >= 3) add(out[id], 'haulBonus', points.threeWicketBonus);
  }
  for (const [id, c] of Object.entries(catches)) if (c >= 3) add(out[id], 'catchBonus', points.threeCatchBonus);
  // Players listed in the playing XIs (if provided) or who appeared in the card
  const xiIds = new Set(appeared);
  for (const t of scorecard?.players || scorecard?.teamInfo?.flatMap?.(t => t.players || []) || []) if (t?.id) xiIds.add(t.id);
  for (const id of xiIds) if (out[id]) add(out[id], 'playingXI', points.playingXI);
  return out;
}

/** Fantasy points for a team's lineup across a set of scored matches. */
export function lineupPoints(lineup, matchScores, rules) {
  let total = 0;
  const perPlayer = {};
  for (const id of lineup?.starters || []) {
    let p = 0;
    for (const ms of matchScores) p += ms[id]?.points || 0;
    const mult = id === lineup.captain ? rules.captainMultiplier : id === lineup.viceCaptain ? rules.viceCaptainMultiplier : 1;
    perPlayer[id] = p * mult;
    total += p * mult;
  }
  return { total: Math.round(total * 10) / 10, perPlayer };
}
