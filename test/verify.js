// Local verification for the rebuilt TV Show Shuffle add-on.
// Run: npm test   (server must be running on :7000 — `npm start` first)
const BASE = process.env.BASE || 'http://localhost:7000';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function get(path) {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`GET ${path} -> HTTP ${res.status}`);
  return res.json();
}

function verifyVideos(videos, expectedCount, label) {
  check(`${label}: ${expectedCount} videos`, videos.length === expectedCount, `got ${videos.length}`);
  const eps = videos.map(v => v.episode);
  check(`${label}: every video has season 1`, videos.every(v => v.season === 1));
  check(`${label}: episode numbers are exactly 1..${expectedCount} in order`,
    eps.length === expectedCount && eps.every((e, i) => e === i + 1),
    `got [${eps.slice(0, 5).join(',')}…]`);
  check(`${label}: all ids are real episode ids (tt…:S:E)`,
    videos.every(v => /^tt\d+:\d+:\d+$/.test(v.id)));
  check(`${label}: nextEpisodeId chains to the next video in the list`,
    videos.slice(0, -1).every((v, i) => v.nextEpisodeId === videos[i + 1].id) &&
    videos[videos.length - 1].nextEpisodeId === undefined);
  check(`${label}: thumbnails present on all videos`,
    videos.every(v => typeof v.thumbnail === 'string' && v.thumbnail.startsWith('http')));
  const groups = new Set(videos.map(v => v.bingeGroup));
  check(`${label}: single bingeGroup for the whole list`, groups.size === 1, [...groups].join(','));
  check(`${label}: titles look like "Show SxxExx"`,
    videos.every(v => / S\d{2}E\d{2}$/.test(v.title)), videos[0]?.title);
  const uniqueIds = new Set(videos.map(v => v.id));
  check(`${label}: no duplicate episodes`, uniqueIds.size === videos.length);
}

(async () => {
  // 1. Manifest
  const manifest = await get('/manifest.json');
  check('manifest id is new (no clash with original)', manifest.id === 'org.skatman.sitcom.shuffle', manifest.id);
  check('manifest idPrefixes use the new prefix', JSON.stringify(manifest.idPrefixes) === JSON.stringify(['skatman_shuffle']));
  check('manifest types/resources', manifest.types.includes('series') && manifest.resources.includes('catalog') && manifest.resources.includes('meta'));
  check('manifest has one series catalog', manifest.catalogs.length === 1 && manifest.catalogs[0].id === 'skatman_shuffle_catalog');

  // 2. Catalog (default config)
  const catalog = await get('/catalog/series/skatman_shuffle_catalog.json');
  check('catalog returns the one playlist series', catalog.metas.length === 1 && catalog.metas[0].id === 'skatman_shuffle_playlist_0', catalog.metas[0]?.name);

  // 3. Meta (default config — 50 episodes)
  const meta = await get('/meta/series/skatman_shuffle_playlist_0.json');
  check('meta series id/name', meta.meta.id === 'skatman_shuffle_playlist_0' && meta.meta.name === '🎲 Sitcom Shuffle');
  verifyVideos(meta.meta.videos, 50, 'default 50-episode playlist');

  // 4. Single-show list (new requirement): Seinfeld only, 10 episodes
  const singleCfg = b64url({ l: [{ n: '🎲 Seinfeld Shuffle', p: 10, m: 'random', s: [{ i: 'tt0098904', n: 'Seinfeld', ss: 9, e: [0, 5, 12, 23, 23, 22, 23, 22, 22, 22] }] }] });
  const singleMeta = await get(`/${singleCfg}/meta/series/skatman_shuffle_playlist_0.json`);
  verifyVideos(singleMeta.meta.videos, 10, 'single-show (Seinfeld) playlist');
  check('single-show playlist is all Seinfeld episodes',
    singleMeta.meta.videos.every(v => v.id.startsWith('tt0098904:')));
  const singleCat = await get(`/${singleCfg}/catalog/series/skatman_shuffle_catalog.json`);
  check('single-show catalog lists the one list', singleCat.metas.length === 1 && singleCat.metas[0].name === '🎲 Seinfeld Shuffle');

  // 5. More than 10 shows (new requirement): 12-show list, no cap
  const twelveShows = [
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
    { i: 'tt0412142', n: 'House', ss: 8, e: [0, 22, 24, 16, 16, 22, 23, 22, 18] },
    { i: 'tt0903747', n: 'Breaking Bad', ss: 5, e: [0, 7, 13, 13, 16, 8] },
  ];
  const twelveCfg = b64url({ l: [{ n: '🎲 12-Show Shuffle', p: 50, m: 'random', s: twelveShows }] });
  const twelveMeta = await get(`/${twelveCfg}/meta/series/skatman_shuffle_playlist_0.json`);
  verifyVideos(twelveMeta.meta.videos, 50, '12-show playlist (no 10-show cap)');
  const showsInTwelve = new Set(twelveMeta.meta.videos.map(v => v.id.split(':')[0]));
  check('12-show playlist draws from more than 10 shows', showsInTwelve.size > 10, `${showsInTwelve.size} shows represented`);

  // 6. Helper endpoints + pages
  const search = await get('/api/search?q=office');
  check('search finds The Office', search.results.some(r => r.id === 'tt0386676'));
  const show = await get('/api/show/tt0386676');
  check('show lookup returns per-season counts', show.n === 'The Office' && show.ss === 9 && show.e[1] === 6);
  const cfgPage = await fetch(BASE + '/configure');
  check('configure page serves', cfgPage.ok && (await cfgPage.text()).includes('Configure'));
  const home = await fetch(BASE + '/');
  check('landing page serves', home.ok && (await home.text()).includes('TV Show Shuffle'));

  // 7. Configured manifest keeps the new id
  const cfgManifest = await get(`/${singleCfg}/manifest.json`);
  check('configured manifest keeps the new id', cfgManifest.id === 'org.skatman.sitcom.shuffle');

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(err => { console.error('ERROR', err); process.exit(1); });
