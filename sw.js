/* Offline support: caches the app shell, Google Fonts and all pronunciation MP3s.
 * Bump CACHE_VERSION when you change the app's code so phones pick up the update.
 * Audio lives in its own cache that survives version bumps; new MP3s are added automatically. */
const CACHE_VERSION = 'hola-peru-v2';
const AUDIO_CACHE = 'hola-peru-audio-v1';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './cards.js',
  './audio-key.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];
const AUDIO_MANIFEST = new URL('./audio/manifest.json', self.location).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION && k !== AUDIO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => cacheAllAudio())
  );
});

// The app sends the list of MP3s after loading audio/manifest.json
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'cache-audio' && Array.isArray(event.data.files)) {
    event.waitUntil(cacheAudioFiles(event.data.files));
  }
});

async function cacheAllAudio() {
  try {
    const res = await fetch(AUDIO_MANIFEST, { cache: 'no-cache' });
    if (!res.ok) return;
    const cache = await caches.open(CACHE_VERSION);
    await cache.put(AUDIO_MANIFEST, res.clone());
    const manifest = await res.json();
    await cacheAudioFiles(manifest.files || []);
  } catch (e) { /* offline or no audio yet: fine */ }
}

let caching = null;
function cacheAudioFiles(files) {
  // one download pass at a time; later calls wait for it, then fill in anything still missing
  caching = (caching || Promise.resolve()).then(async () => {
    const cache = await caches.open(AUDIO_CACHE);
    const have = new Set((await cache.keys()).map((r) => r.url));
    const missing = files
      .map((f) => new URL('./audio/' + f, self.location).href)
      .filter((url) => !have.has(url));
    for (let i = 0; i < missing.length; i += 8) {
      await Promise.all(missing.slice(i, i + 8).map(async (url) => {
        try {
          const res = await fetch(url);
          if (res.ok) await cache.put(url, res);
        } catch (e) { /* try again next time */ }
      }));
    }
  });
  return caching;
}

// iOS Safari asks for audio in byte ranges and won't play a cached file without a proper 206 reply.
async function rangeReply(response, rangeHeader) {
  const buf = await response.arrayBuffer();
  const size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(rangeHeader || '');
  let start = 0, end = size - 1;
  if (m) {
    if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); }
    else {
      if (m[1] !== '') start = Number(m[1]);
      if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
    }
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

async function audioResponse(request) {
  const url = new URL(request.url);
  url.search = '';
  const cache = await caches.open(AUDIO_CACHE);
  let res = await cache.match(url.href);
  if (!res) {
    try {
      const net = await fetch(url.href); // always fetch the whole file, then slice
      if (!net.ok) return net;
      await cache.put(url.href, net.clone());
      res = net;
    } catch (e) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  }
  const range = request.headers.get('range');
  return range ? rangeReply(res, range) : res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  // pronunciation MP3s: cache-first (they never change once generated)
  if (sameOrigin && url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(audioResponse(req));
    return;
  }

  // the audio list: network-first so newly generated audio shows up right away
  if (sameOrigin && url.href.split('?')[0] === AUDIO_MANIFEST) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE_VERSION).then((c) => c.put(AUDIO_MANIFEST, copy)));
        }
        return res;
      }).catch(() => caches.match(AUDIO_MANIFEST).then((r) => r || new Response('{"files":[]}', { headers: { 'Content-Type': 'application/json' } })))
    );
    return;
  }

  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return;

  // everything else: stale-while-revalidate (instant + works offline)
  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: sameOrigin });
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const res = await network;
      if (res) return res;
      if (req.mode === 'navigate') return cache.match('./index.html');
      return new Response('', { status: 504, statusText: 'Offline' });
    })
  );
});
