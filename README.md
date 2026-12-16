# IPL Fantasy League

A season-long IPL fantasy league that plays like an NFL fantasy league: a snake draft, a weekly starting XI with captain and vice-captain, free-agent pickups and trades. It's **points-based**, so there are no head-to-head matchups. Every team's weekly score adds up, and the **highest total at the end of the regular season wins**.

## Squad rules (CricBattle-style, editable in Settings)

CricBattle lets private-league admins customise squad size, role mix and scoring. The defaults below follow CricBattle's published IPL league shape (1 WK, 4 BAT, 2 AR, 4 BOWL plus reserves) and the IPL's 4-overseas rule:

| Rule | Default |
|---|---|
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

The browser never sees the API key. It calls `/api/<endpoint>` on a small local Node server (`server/proxy.mjs`), and that server adds the key and forwards the request to `https://api.cricapi.com/v1`. Endpoints used: `series`, `series_info`, `series_squad`, `match_scorecard`. Responses are cached for 5 minutes to save the daily hit quota.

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

## Data storage

League state lives in the browser's `localStorage`, with JSON export and import under Settings. It's a single-device "commissioner" app: use the **Managing** dropdown to act for each team. If several people need to share one league from different devices, the app needs a shared backend.

## Deploying (read before publishing)

`npm run predeploy` blocks a static deploy unless a server-side proxy URL is configured. GitHub Pages only serves static files, so it can't run the proxy. Calling CricketData.org directly from a Pages site would put the key in every visitor's browser. Options:

1. **Pages frontend + small hosted proxy (recommended).** Deploy `server/proxy.mjs`'s logic as a Cloudflare Worker, Vercel or Netlify function, or similar, with the key stored as that platform's secret. Point the app's *Proxy base URL* at it and lock CORS to your Pages origin.
2. **Build-time snapshots.** A scheduled GitHub Action reads the key from repo secrets, fetches scorecards, and commits plain JSON to the site. No key ships, but data is only as fresh as the schedule.
3. **Pages in demo mode only.** Publish the static site with demo data. Live play happens locally with `npm start`.
4. **Host the whole app on a server** (Render, Fly.io, a VPS) instead of Pages.
