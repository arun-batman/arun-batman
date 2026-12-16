# Super Cricket Fantasy

An IPL fantasy league app for **up to 12 teams**.


A season-long IPL fantasy league that plays like an NFL fantasy league: a snake draft, a weekly starting XI with captain and vice-captain, free-agent pickups and trades. It's **points-based**, so there are no head-to-head matchups. Every team's weekly score adds up, and the **highest total at the end of the regular season wins**.

## Squad rules (CricBattle-style, editable in Settings)

CricBattle lets private-league admins customise squad size, role mix and scoring. The defaults below follow CricBattle's published IPL league shape (1 WK, 4 BAT, 2 AR, 4 BOWL plus reserves) and the IPL's 4-overseas rule:

| Rule | Default |
|---|---|
| League size | 2–12 teams (12 is a hard cap) |
| Squad | 15 players (11 starters + 4 bench) |
| Starting XI roles | WK 1–4 · BAT 3–6 · AR 1–4 · BOWL 3–6 |
| Squad roles | WK 1–4 · BAT 4–8 · AR 2–6 · BOWL 4–8 |
| Overseas | max 4 in the XI, 8 in the squad |
| Per IPL franchise | max 7 in a squad |
| Captain / vice-captain | ×2 / ×1.5 |
| Transfers | 3 free-agent adds per week |
| Lineup lock | when the week's first IPL match starts |

The points table is a standard T20 table (runs, boundaries, milestones, wickets, LBW/bowled bonus, hauls, maidens, catches, stumpings, run-outs, economy and strike-rate bands), and it's also editable.

## Data: CricketData.org

The browser never sees the API key. It calls `/api/<endpoint>` on a proxy: the local Node server (`server/proxy.mjs`) or the Cloudflare Worker (`worker/`). The proxy adds the key, forwards the request to `https://api.cricapi.com/v1`, and drops the `apikey` field that CricketData echoes back in responses.

| Used for | Endpoint | CricketData plan |
|---|---|---|
| Find the IPL series | `series?search=` | Basic |
| Fixtures (weeks, lock times, `fantasyEnabled`) | `series_info` | Basic (docs: pull at most 2–3 times a day; cached 8 h) |
| Player pool | `series_squad`, falling back to `match_squad` | `series_squad` is documented as "coming soon"; `match_squad` is a **Fantasy API** |
| Scoring (default) | `match_scorecard`, scored with this app's editable points table | **Fantasy API** |
| Scoring (optional) | `match_points` with your member-area ruleset (Settings → Points source) | **Fantasy API** |

**Fantasy APIs need a paid CricketData plan.** Per the [Fantasy API docs](https://cricketdata.org/how-to-use-fantasy-cricket-api.aspx), using them on the free plan carries a usage penalty, and not every match is covered. Matches with `fantasyEnabled: false` are skipped. Responses are cached per endpoint: about 2 minutes for live scores, and hours for series, fixtures and squads.

### Set the key (never committed)

Use one of these. Both files are in `.gitignore`:

```bash
export CRICKETDATA_API_KEY=your-key          # shell env var
# or
cp .env.example .env                          # then fill in CRICKETDATA_API_KEY
# or
cp config.example.json config.local.json      # then fill in apiKey
```

### Run

```bash
npm start            # http://localhost:8787
npm test             # unit + proxy tests
npm run check:key    # scan the publishable site for key exposure
```

To try it without a key, choose **Demo** as the data source. Demo mode uses fictional generated players and scorecards.

## Design

A dark, mobile-first interface: bottom tab bar (Team, Weekly, Players, League, Draft), color-coded role pills (WK, BAT, AR, BOWL), a snake-draft board grid, tap-a-player action sheets, and one-tap bench swaps. The Inter typeface (SIL Open Font License, `public/fonts/`) is bundled with the site, so no third-party font service is needed.

## Data storage

League state lives in the browser's `localStorage`, with JSON export and import under Settings. It's a single-device "commissioner" app: use the **Managing** dropdown to act for each team. If several people need to share one league from different devices, the app needs a shared backend.

## Deploying: GitHub Pages + Cloudflare Worker proxy

GitHub Pages only serves static files, so it can't keep a secret. The key lives in a small **Cloudflare Worker** (`worker/`), and the Pages site calls it. The Worker:

- adds the key on the server side and strips any key a browser tries to send;
- answers only requests from `ALLOWED_ORIGINS` (your Pages site and localhost), so nobody else can spend your quota;
- caches responses for 5 minutes to save your daily hits.

### 1. Deploy the Worker (one-time, about 5 minutes)

```bash
cd worker
npx wrangler login                                 # opens a browser; free Cloudflare account
npx wrangler secret put CRICKETDATA_API_KEY        # paste the key at the prompt (never stored in git)
npx wrangler deploy                                # prints https://ipl-fantasy-proxy.<you>.workers.dev
```

### 2. Publish the site pointing at it

```bash
PUBLIC_PROXY_URL=https://ipl-fantasy-proxy.<you>.workers.dev/api npm run deploy
```

`npm run deploy` copies `public/`, writes the proxy URL into `site-config.js` (a public URL, not a secret), runs the key-exposure check, and only then force-pushes the build to the `gh-pages` branch. Without `PUBLIC_PROXY_URL` it publishes in demo mode. You can also paste the Worker URL into **Settings → Proxy base URL** on the live site.

If you use a custom domain, add it to `ALLOWED_ORIGINS` in `worker/wrangler.toml` and run `npx wrangler deploy` again.
