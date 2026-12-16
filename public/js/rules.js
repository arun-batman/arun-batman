// Squad rules, modelled on CricBattle private-league squad rules.
// CricBattle lets the league admin customise squad size, role mix and scoring,
// so every value here is a default that the commissioner can edit in Settings.
// The default XI shape (1 WK, 4 BAT, 2 AR, 4 BOWL + reserves) follows
// CricBattle's published IPL league format; overseas caps follow the IPL's
// own 4-overseas-in-the-XI rule.

export const ROLES = ['WK', 'BAT', 'AR', 'BOWL'];
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 12; // league size cap: 12 teams at most
export const ROLE_LABELS = { WK: 'Wicket-keeper', BAT: 'Batter', AR: 'All-rounder', BOWL: 'Bowler' };

export const DEFAULT_RULES = {
  squadSize: 15,          // 11 starters + 4 reserves ("bench")
  xiSize: 11,
  // Role limits for the starting XI each week
  xiRoles: {
    WK: { min: 1, max: 4 },
    BAT: { min: 3, max: 6 },
    AR: { min: 1, max: 4 },
    BOWL: { min: 3, max: 6 },
  },
  // Role limits for the whole squad (so a full XI is always possible)
  squadRoles: {
    WK: { min: 1, max: 4 },
    BAT: { min: 4, max: 8 },
    AR: { min: 2, max: 6 },
    BOWL: { min: 4, max: 8 },
  },
  maxOverseasXI: 4,
  maxOverseasSquad: 8,
  maxPerIplTeam: 7,        // per real IPL franchise, across the squad
  captainMultiplier: 2,
  viceCaptainMultiplier: 1.5,
  // League structure: points-based (highest season total wins), NFL-style draft & weekly lineups
  draftType: 'snake',
  regularSeasonWeeks: 0,  // 0 = every week of the IPL league stage counts
  maxTransfersPerWeek: 3,  // free-agent adds per week
  tradeDeadlineWeek: 0,   // 0 = no trade deadline
};

export function mergeRules(custom = {}) {
  return {
    ...DEFAULT_RULES,
    ...custom,
    xiRoles: { ...DEFAULT_RULES.xiRoles, ...(custom.xiRoles || {}) },
    squadRoles: { ...DEFAULT_RULES.squadRoles, ...(custom.squadRoles || {}) },
  };
}

function countBy(players, fn) {
  const out = {};
  for (const p of players) { const k = fn(p); out[k] = (out[k] || 0) + 1; }
  return out;
}

/**
 * Validate a full squad. `complete` = true demands the exact squad size and
 * role minimums; false (during the draft) only checks the caps.
 */
export function validateSquad(players, rules = DEFAULT_RULES, { complete = true } = {}) {
  const errors = [];
  if (players.length > rules.squadSize) errors.push(`Squad has ${players.length} players; max is ${rules.squadSize}.`);
  if (complete && players.length < rules.squadSize) errors.push(`Squad has ${players.length} players; needs ${rules.squadSize}.`);

  const roles = countBy(players, p => p.role);
  for (const r of ROLES) {
    const n = roles[r] || 0;
    const { min, max } = rules.squadRoles[r];
    if (n > max) errors.push(`Too many ${ROLE_LABELS[r]}s in squad (${n}/${max}).`);
    if (complete && n < min) errors.push(`Need at least ${min} ${ROLE_LABELS[r]}(s) in squad (have ${n}).`);
  }
  const overseas = players.filter(p => p.overseas).length;
  if (overseas > rules.maxOverseasSquad) errors.push(`Too many overseas players in squad (${overseas}/${rules.maxOverseasSquad}).`);

  const teams = countBy(players, p => p.iplTeam);
  for (const [t, n] of Object.entries(teams)) {
    if (n > rules.maxPerIplTeam) errors.push(`Too many players from ${t} (${n}/${rules.maxPerIplTeam}).`);
  }
  return errors;
}

/**
 * Could adding `player` to `squad` still lead to a legal complete squad?
 * Used by the draft and by free-agent pickups.
 */
export function canAdd(squad, player, rules = DEFAULT_RULES) {
  const next = [...squad, player];
  const capErrors = validateSquad(next, rules, { complete: false });
  if (capErrors.length) return capErrors;
  // Make sure the remaining slots can still satisfy every role minimum.
  const roles = countBy(next, p => p.role);
  const stillNeeded = ROLES.reduce((s, r) => s + Math.max(0, rules.squadRoles[r].min - (roles[r] || 0)), 0);
  const slotsLeft = rules.squadSize - next.length;
  if (stillNeeded > slotsLeft) return [`Picking this ${ROLE_LABELS[player.role]} would leave too few slots for required roles.`];
  return [];
}

/** Validate a weekly starting XI with captain and vice-captain. */
export function validateLineup(lineup, squad, rules = DEFAULT_RULES) {
  const errors = [];
  const { starters = [], captain, viceCaptain } = lineup || {};
  const byId = new Map(squad.map(p => [p.id, p]));
  const xi = starters.map(id => byId.get(id)).filter(Boolean);
  if (xi.length !== starters.length) errors.push('Lineup contains players who are not in the squad.');
  if (new Set(starters).size !== starters.length) errors.push('Lineup contains duplicate players.');
  if (xi.length !== rules.xiSize) errors.push(`Starting XI must have ${rules.xiSize} players (has ${xi.length}).`);

  const roles = countBy(xi, p => p.role);
  for (const r of ROLES) {
    const n = roles[r] || 0;
    const { min, max } = rules.xiRoles[r];
    if (n < min) errors.push(`XI needs at least ${min} ${ROLE_LABELS[r]}(s) (has ${n}).`);
    if (n > max) errors.push(`XI allows at most ${max} ${ROLE_LABELS[r]}s (has ${n}).`);
  }
  const overseas = xi.filter(p => p.overseas).length;
  if (overseas > rules.maxOverseasXI) errors.push(`XI allows at most ${rules.maxOverseasXI} overseas players (has ${overseas}).`);

  if (!captain || !starters.includes(captain)) errors.push('Pick a captain from your XI.');
  if (!viceCaptain || !starters.includes(viceCaptain)) errors.push('Pick a vice-captain from your XI.');
  if (captain && captain === viceCaptain) errors.push('Captain and vice-captain must be different players.');
  return errors;
}

/** Build a legal default XI from a squad (best projected first). */
export function autoLineup(squad, rules = DEFAULT_RULES, scoreFn = () => 0) {
  const sorted = [...squad].sort((a, b) => scoreFn(b) - scoreFn(a));
  const starters = [];
  const roles = {};
  let overseas = 0;
  const take = p => { starters.push(p.id); roles[p.role] = (roles[p.role] || 0) + 1; if (p.overseas) overseas++; };
  // First satisfy minimums, then fill by score.
  for (const r of ROLES) {
    for (const p of sorted) {
      if ((roles[r] || 0) >= rules.xiRoles[r].min) break;
      if (p.role === r && !starters.includes(p.id) && (!p.overseas || overseas < rules.maxOverseasXI)) take(p);
    }
  }
  for (const p of sorted) {
    if (starters.length >= rules.xiSize) break;
    if (starters.includes(p.id)) continue;
    if ((roles[p.role] || 0) >= rules.xiRoles[p.role].max) continue;
    if (p.overseas && overseas >= rules.maxOverseasXI) continue;
    take(p);
  }
  const byId = new Map(squad.map(p => [p.id, p]));
  const ranked = [...starters].sort((a, b) => scoreFn(byId.get(b)) - scoreFn(byId.get(a)));
  return { starters, captain: ranked[0] || null, viceCaptain: ranked[1] || null };
}
