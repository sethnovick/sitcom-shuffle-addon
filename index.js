// 🎲 TV Show Shuffle — rebuilt Stremio add-on (skatman version)
//
// Serves shuffled sitcom playlists as a virtual series. Rebuilt from scratch
// because the original add-on's source is unavailable.
//
// THE FIX (vs the original): every video in the meta carries numeric
// `season` (1) and `episode` (1..N in playlist order) — the virtual series
// is treated as one season of N shuffled episodes. Nuvio's player
// (getNextEpisodeInSequence) drops episodes with no season/episode numbers,
// which is why the original never showed a mid-episode Next button.
// bingeGroup / nextEpisodeId are kept for the end-of-episode prompt, but the
// players ignore them for the Next button.
//
// No API keys. Episode lists and thumbnails come from Cinemeta
// (https://v3-cinemeta.strem.io), with a fallback to the per-season episode
// counts stored in the config if Cinemeta is unreachable.
//
// Config lives in the URL path as base64url JSON, exactly like the original:
//   {"l":[{"n":"🎲 Sitcom Shuffle","p":50,"m":"random",
//          "s":[{"i":"tt0098904","n":"Seinfeld","ss":9,"e":[0,5,12,...]}]}]}
// There is NO limit on shows per list — add as many as you like, and a list
// with a single show is a shuffle of just that show.

const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 7000;

const ADDON_ID = 'org.skatman.sitcom.shuffle';
const ADDON_NAME = '🎲 TV Show Shuffle';
const ADDON_VERSION = '1.0.0';
const CATALOG_ID = 'skatman_shuffle_catalog';
const ID_PREFIX = 'skatman_shuffle';
const CINEMETA = 'https://v3-cinemeta.strem.io';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h, in-memory

// ---- default config: 11 shows (the original's 10 plus Arrested Development), playlist size 50, random ----
const DEFAULT_SHOWS = [
  { i: 'tt0098904', n: 'Seinfeld', ss: 9, e: [0, 5, 12, 23, 23, 22, 23, 22, 22, 22] },
  { i: 'tt0386676', n: 'The Office', ss: 9, e: [0, 6, 22, 23, 14, 26, 26, 25, 24, 23] },
  { i: 'tt1266020', n: 'Parks and Recreation', ss: 7, e: [0, 6, 24, 16, 22, 22, 22, 12] },
  { i: 'tt0108778', n: 'Friends', ss: 10, e: [0, 24, 24, 25, 24, 24, 25, 24, 24, 23, 19] },
  { i: 'tt3526078', n: "Schitt's Creek", ss: 6, e: [0, 13, 13, 13, 13, 14, 14] },
  { i: 'tt2467372', n: 'Brooklyn Nine-Nine', ss: 8, e: [0, 22, 23, 23, 22, 22, 18, 13, 10] },
  { i: 'tt1439629', n: 'Community', ss: 6, e: [0, 25, 24, 23, 13, 13, 13] },
  { i: 'tt0898266', n: 'The Big Bang Theory', ss: 12, e: [0, 17, 23, 23, 24, 24, 24, 24, 24, 24, 25, 24, 24] },
  { i: 'tt0369179', n: 'Two and a Half Men', ss: 12, e: [0, 24, 24, 24, 24, 19, 24, 22, 16, 24, 23, 22, 16] },
  { i: 'tt1442437', n: 'Modern Family', ss: 11, e: [0, 24, 24, 24, 24, 24, 24, 22, 22, 22, 22, 18] },
  { i: 'tt0367279', n: 'Arrested Development', ss: 5, e: [0, 22, 18, 13, 15, 16] },
];
const DEFAULT_CONFIG = { l: [{ n: '🎲 Sitcom Shuffle', p: 50, m: 'random', s: DEFAULT_SHOWS }] };

// ---- base64url helpers (config lives in the URL path, like the original) ----
function encodeConfig(config) {
  return Buffer.from(JSON.stringify(config), 'utf8').toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeConfig(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  const cfg = JSON.parse(Buffer.from(s, 'base64').toString('utf8'));
  if (!cfg || !Array.isArray(cfg.l)) throw new Error('bad config');
  return cfg;
}
function parseConfigParam(param) {
  if (!param) return DEFAULT_CONFIG;
  try { return decodeConfig(param); } catch { return null; }
}

// ---- Cinemeta: episode lists + thumbnails (no API keys) ----
const showCache = new Map(); // imdb id -> { at, data }

async function fetchJson(url, timeoutMs = 8000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// Fallback when Cinemeta is unreachable: build the episode list from the
// per-season counts stored in the config (e[0] is unused, e[s] = season s).
function fallbackEpisodes(show) {
  const eps = [];
  for (let s = 1; s <= (show.ss || 0); s++) {
    const count = (show.e && show.e[s]) || 0;
    for (let ep = 1; ep <= count; ep++) {
      eps.push({ id: `${show.i}:${s}:${ep}`, season: s, episode: ep, thumbnail: null, released: null });
    }
  }
  return eps;
}

async function getShowData(show) {
  const cached = showCache.get(show.i);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;
  let data;
  try {
    const json = await fetchJson(`${CINEMETA}/meta/series/${show.i}.json`);
    const meta = json.meta || {};
    // Season 0 (specials/pilots) is excluded, matching the original's counts.
    const episodes = (meta.videos || [])
      .filter(v => typeof v.season === 'number' && v.season > 0 && typeof v.episode === 'number')
      .map(v => ({
        id: v.id,
        season: v.season,
        episode: v.episode,
        thumbnail: v.thumbnail || null,
        released: v.released || null,
      }));
    if (!episodes.length) throw new Error('no episodes in Cinemeta meta');
    data = { name: meta.name || show.n, poster: meta.poster || null, episodes };
  } catch (err) {
    console.warn(`[shuffle] Cinemeta failed for ${show.i} (${show.n}): ${err.message} — using config counts`);
    data = { name: show.n, poster: null, episodes: fallbackEpisodes(show) };
  }
  showCache.set(show.i, { at: Date.now(), data });
  return data;
}

// ---- playlist building ----
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const pad2 = n => String(n).padStart(2, '0');

async function buildVideos(list, listIndex) {
  const pool = [];
  for (const show of (list.s || [])) {
    const data = await getShowData(show);
    for (const ep of data.episodes) pool.push({ ...ep, showName: data.name });
  }
  shuffleInPlace(pool);
  const size = Math.max(0, Math.min(list.p || 50, pool.length));
  const picked = pool.slice(0, size);
  const bingeGroup = `${ID_PREFIX}_${listIndex}`;
  return picked.map((ep, idx) => {
    const video = {
      id: ep.id,
      title: `${ep.showName} S${pad2(ep.season)}E${pad2(ep.episode)}`,
      // THE FIX: Nuvio's player only offers its Next button when episodes
      // carry numeric season/episode. One virtual season, episodes 1..N in
      // playlist order — the next item in the list IS the next random episode.
      season: 1,
      episode: idx + 1,
      bingeGroup,
    };
    if (ep.thumbnail) video.thumbnail = ep.thumbnail;
    if (ep.released) video.released = ep.released;
    if (idx < picked.length - 1) video.nextEpisodeId = picked[idx + 1].id;
    return video;
  });
}

async function metaForList(config, listIndex) {
  const list = config.l[listIndex];
  if (!list) return null;
  const videos = await buildVideos(list, listIndex);
  let poster = null;
  if (list.s && list.s[0]) {
    try { poster = (await getShowData(list.s[0])).poster; } catch { poster = null; }
  }
  const meta = {
    id: `${ID_PREFIX}_playlist_${listIndex}`,
    type: 'series',
    name: list.n,
    description: `Random sitcom playlist — ${list.n}.`,
    genres: ['Comedy', 'Sitcom'],
    videos,
  };
  if (poster) meta.poster = poster;
  return meta;
}

function manifestFor(req, config) {
  const base = `${req.protocol}://${req.get('host')}`;
  return {
    id: ADDON_ID,
    version: ADDON_VERSION,
    name: ADDON_NAME,
    description: 'Randomly generated TV show playlists. Streams via your other installed addons.',
    resources: ['catalog', 'meta'],
    types: ['series'],
    idPrefixes: [ID_PREFIX],
    behaviorHints: { configurable: true, configurationRequired: false },
    catalogs: [{ type: 'series', id: CATALOG_ID, name: '🎲 Show Shuffle' }],
    configureUrl: `${base}/configure/${encodeConfig(config)}`,
  };
}

// ---- routes ----
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/configure', (req, res) => res.sendFile(path.join(__dirname, 'public', 'configure.html')));
app.get('/configure/:config', (req, res) => res.sendFile(path.join(__dirname, 'public', 'configure.html')));

// Search shows by name (proxied to Cinemeta so the configure page never
// hits CORS issues). Used by the configure page's "add show" box.
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  try {
    const json = await fetchJson(`${CINEMETA}/catalog/series/top/search=${encodeURIComponent(q)}.json`);
    res.json({ results: (json.metas || []).slice(0, 10).map(m => ({ id: m.id, name: m.name, poster: m.poster || null })) });
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
});

// Resolve one show to the config entry the add-on stores
// ({i, n, ss, e} — per-season episode counts, e[0] unused).
app.get('/api/show/:imdb', async (req, res) => {
  const imdb = req.params.imdb;
  if (!/^tt\d+$/.test(imdb)) return res.status(400).json({ error: 'expected an IMDb id like tt0098904' });
  try {
    const json = await fetchJson(`${CINEMETA}/meta/series/${imdb}.json`);
    const meta = json.meta || {};
    const counts = [0];
    let maxSeason = 0;
    for (const v of (meta.videos || [])) {
      if (typeof v.season === 'number' && v.season > 0 && typeof v.episode === 'number') {
        counts[v.season] = (counts[v.season] || 0) + 1;
        maxSeason = Math.max(maxSeason, v.season);
      }
    }
    for (let s = 0; s <= maxSeason; s++) if (counts[s] === undefined) counts[s] = 0;
    res.json({ i: imdb, n: meta.name || imdb, ss: maxSeason, e: counts, poster: meta.poster || null });
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
});

function configFromReq(req, res) {
  const cfg = parseConfigParam(req.params.config);
  if (!cfg) { res.status(400).json({ err: 'invalid config in URL' }); return null; }
  return cfg;
}

app.get('/manifest.json', (req, res) => res.json(manifestFor(req, DEFAULT_CONFIG)));
app.get('/:config/manifest.json', (req, res) => {
  const cfg = configFromReq(req, res); if (!cfg) return;
  res.json(manifestFor(req, cfg));
});

async function catalogHandler(req, res, config) {
  if (req.params.type !== 'series' || req.params.id !== CATALOG_ID) {
    return res.status(404).json({ err: 'catalog not found' });
  }
  const metas = [];
  for (let i = 0; i < config.l.length; i++) {
    const list = config.l[i];
    let poster = null;
    if (list.s && list.s[0]) {
      try { poster = (await getShowData(list.s[0])).poster; } catch { poster = null; }
    }
    const item = {
      id: `${ID_PREFIX}_playlist_${i}`,
      type: 'series',
      name: list.n,
      description: `Random sitcom playlist — ${list.n}.`,
      genres: ['Comedy', 'Sitcom'],
    };
    if (poster) item.poster = poster;
    metas.push(item);
  }
  res.json({ metas });
}

app.get('/catalog/:type/:id.json', async (req, res) => catalogHandler(req, res, DEFAULT_CONFIG));
app.get('/:config/catalog/:type/:id.json', async (req, res) => {
  const cfg = configFromReq(req, res); if (!cfg) return;
  await catalogHandler(req, res, cfg);
});

async function metaHandler(req, res, config) {
  const m = new RegExp(`^${ID_PREFIX}_playlist_(\\d+)$`).exec(req.params.id);
  if (req.params.type !== 'series' || !m) return res.status(404).json({ err: 'meta not found' });
  const meta = await metaForList(config, Number(m[1]));
  if (!meta) return res.status(404).json({ err: 'meta not found' });
  res.json({ meta });
}

app.get('/meta/:type/:id.json', async (req, res) => metaHandler(req, res, DEFAULT_CONFIG));
app.get('/:config/meta/:type/:id.json', async (req, res) => {
  const cfg = configFromReq(req, res); if (!cfg) return;
  await metaHandler(req, res, cfg);
});

app.listen(PORT, () => console.log(`🎲 TV Show Shuffle listening on :${PORT}`));
