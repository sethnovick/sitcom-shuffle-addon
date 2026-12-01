# 🎲 TV Show Shuffle — rebuilt Stremio add-on

A Stremio add-on that turns your favourite sitcoms into one big shuffled
playlist. Open the playlist in Nuvio (or Stremio), play an episode, and hit
**Next** to jump to the next random episode — no autoplay needed.

This is a from-scratch rebuild of the original
`typical-noel-sitcom-shuffle` add-on, whose source was lost. It reproduces
the original's behaviour exactly — same config-in-URL scheme, same
10-show / 50-episode default, same `bingeGroup` / `nextEpisodeId`
chaining — plus the one fix below, plus two improvements: **no cap on the
number of shows** and **single-show shuffles**.

## The fix: why the Next button now shows

Nuvio's player decides whether to show its mid-episode **Next** button from
the episode's `season` and `episode` numbers
(`getNextEpisodeInSequence` in NuvioTVSmart). The original add-on's videos
had no `season`/`episode` fields, so the player filtered the whole playlist
to nothing and the button never appeared. `bingeGroup` / `nextEpisodeId`
are ignored by the players — they only feed the end-of-episode prompt.

Every video this add-on serves carries:

```json
{ "season": 1, "episode": 12, ... }
```

i.e. the virtual playlist is treated as **one season of N shuffled
episodes** (`episode: 1..N` in playlist order). The next item in the list
*is* the next random episode, so the player finds it and shows Next.

## What it serves

- **Manifest** — id `org.skatman.sitcom.shuffle` (new, so it installs
  alongside the original without clashing), types `["series"]`,
  idPrefix `skatman_shuffle`, catalog + meta, configurable.
- **Catalog** — one series per playlist list
  (`skatman_shuffle_playlist_0`, `_1`, …).
- **Meta** — a virtual series whose `videos` are shuffled episodes:
  `id` is the real episode id (`tt0098904:5:18`), `title` is
  `"Seinfeld S05E18"`, plus `thumbnail`, `bingeGroup`,
  `nextEpisodeId` (absent on the last video), `released`, and the fix
  fields `season: 1`, `episode: 1..N`.
- **Default config** (no config in the URL): one list,
  "🎲 Sitcom Shuffle", 50 random episodes from Seinfeld, The Office,
  Parks and Recreation, Friends, Schitt's Creek, Brooklyn Nine-Nine,
  Community, The Big Bang Theory, Two and a Half Men, Modern Family,
  Arrested Development.
- **Episode data** comes from Cinemeta
  (`https://v3-cinemeta.strem.io/meta/series/<imdb>.json`) — per-episode
  thumbnails included. **No API keys anywhere.** Season 0 (specials) is
  excluded, matching the original. If Cinemeta is unreachable, the add-on
  falls back to the per-season episode counts stored in the config.
  Episode lists are cached in memory for 6 hours.

## Config format

The config lives in the URL path as base64url JSON, exactly like the
original — so existing configured install URLs keep working if you swap
the host:

```json
{"l": [{"n": "🎲 Sitcom Shuffle", "p": 50, "m": "random",
        "s": [{"i": "tt0098904", "n": "Seinfeld", "ss": 9,
               "e": [0, 5, 12, 23, 23, 22, 23, 22, 22, 22]}]}]}
```

- `l` — lists (any number). `n` — list name. `p` — playlist size.
  `m` — mode (`"random"`). `s` — shows (**no limit**; a list with a
  single show is a shuffle of just that show). `i` — IMDb id, `n` —
  name, `ss` — season count, `e` — per-season episode counts
  (`e[0]` unused, `e[s]` = episodes in season `s`).

## Run locally

Requires Node.js 18+ (uses the built-in `fetch`).

```bash
npm install
npm start          # listens on :7000 (or $PORT)
```

Then:

- `http://localhost:7000/manifest.json`
- `http://localhost:7000/catalog/series/skatman_shuffle_catalog.json`
- `http://localhost:7000/meta/series/skatman_shuffle_playlist_0.json`
- `http://localhost:7000/configure` — build your own playlists
- `http://localhost:7000/` — landing page with install links

### Test

```bash
npm test           # node test/verify.js — 41 checks
```

It verifies the default 50-episode playlist (season 1 on every video,
episodes exactly 1–50 in order, real episode ids, `nextEpisodeId`
chaining, thumbnails, no duplicates), a single-show Seinfeld list, and
a 12-show list (proving there is no 10-show cap), plus the search/show
helper endpoints and both HTML pages.

## Configure playlists

Open `/configure` (or the `configureUrl` in the manifest) and:

- **Add shows**: type a name, pick from the search results. Add as many
  as you like — no cap.
- **Single-show shuffle**: use the "Quick: single-show shuffle" box —
  pick one show and it becomes its own playlist
  (e.g. "🎲 Seinfeld Shuffle").
- **Add a playlist** for another list, set each list's episode count.
- **Get install link** gives you the manifest URL for that exact
  configuration (and a Stremio install link).

## Deploy to Koyeb (free tier — recommended)

Koyeb's free tier is 1 web service (512 MB RAM, 0.1 vCPU), no credit
card, automatic HTTPS on `*.koyeb.app`, auto-deploy on every git push.
Free instances scale to zero after ~1 hour idle and wake in a few
seconds on the next request — fine for an add-on.

1. Put this folder in a GitHub repo and push it:
   ```bash
   git init && git add . && git commit -m "TV Show Shuffle add-on"
   git remote add origin https://github.com/<you>/sitcom-shuffle-addon.git
   git push -u origin main
   ```
2. Sign up at https://app.koyeb.com (GitHub login is fastest, no card).
3. **Create Service → Web Service → GitHub** → pick the repo and branch.
4. Builder: **Buildpack** (Koyeb auto-detects Node from `package.json`).
   Run command: `npm start`. Port: leave as Koyeb sets it — the app
   listens on `$PORT` automatically.
5. Instance type: **Free** (Eco / Nano). Region: Frankfurt or
   Washington D.C. (the free-tier regions).
6. Click **Deploy**. A few minutes later you get
   `https://<your-app>.koyeb.app` — your manifest URL is
   `https://<your-app>.koyeb.app/manifest.json`.

## Alternative: Render (free tier)

Render's free web services spin down after 15 minutes idle and take
about a minute to wake on the next request — the add-on still works,
the first load after idle is just slow. (Koyeb's wake is a few seconds,
which is why it's the first choice.)

1. Push the repo to GitHub as above.
2. https://dashboard.render.com → **New → Web Service** → pick the repo.
3. Runtime: **Node**. Build command: `npm install`. Start command:
   `node index.js`. Plan: **Free**.
4. Deploy. Your manifest URL is
   `https://<your-app>.onrender.com/manifest.json`.

## Install in Nuvio

1. Copy your manifest URL (`https://<your-app>.koyeb.app/manifest.json`,
   or with a config: `https://<your-app>.koyeb.app/<config>/manifest.json`).
2. In Nuvio (web): **Addons → Add Addon** → paste the URL → Install.
3. It installs as **🎲 TV Show Shuffle**, alongside the original — the
   two don't clash (different manifest id / idPrefix). Once you've
   confirmed the new one works and the Next button appears, you can
   delete the original from the addons page.
4. To change shows or playlist size later, open
   `https://<your-app>.koyeb.app/configure`, adjust, and use the new
   install link it generates.

## How it works

| Endpoint | What it does |
|---|---|
| `GET /manifest.json` | Add-on manifest (default config) |
| `GET /:config/manifest.json` | Manifest for a configured install |
| `GET /catalog/series/skatman_shuffle_catalog.json` | The playlist series(es) |
| `GET /meta/series/skatman_shuffle_playlist_:n.json` | The shuffled episode list (re-randomised per load) |
| `GET /configure` | Playlist builder UI |
| `GET /api/search?q=…` | Show search (proxied to Cinemeta) |
| `GET /api/show/:imdb` | One show's config entry (`{i, n, ss, e}`) |

A new playlist is generated on every meta load, so the `episode: 1..N`
numbering is per-load — within one playback session the list is fixed,
so Next always goes to the next episode in that session's shuffle.

## Troubleshooting

- **First load is slow** — the server fetches 11 shows from Cinemeta
  the first time (then caches them for 6h). Later loads are instant.
- **Cold start on the free tier** — after idle, the first request wakes
  the instance (a few seconds on Koyeb, ~1 minute on Render). Just
  retry the load once.
- **Next button still missing** — make sure you're playing from the
  *new* add-on (🎲 TV Show Shuffle, `org.skatman.sitcom.shuffle`),
  not the original. Check the meta at
  `/meta/series/skatman_shuffle_playlist_0.json` — every video should
  have `"season": 1` and `"episode": <number>`.
