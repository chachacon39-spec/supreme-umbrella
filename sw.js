/* Quill & Ledger — service worker.
   Precaches the app shell so the desk opens offline. Code (HTML, CSS, JS,
   manifest) is network-first with a cache fallback, so a deployed update
   reaches installed users on their next online open instead of being masked
   forever by a stale precache; static assets (icons) are
   stale-while-revalidate. It never touches user data: drafts live in
   localStorage and are not cached or intercepted here. */

// Bump this whenever the precache list or strategy changes. The activate
// handler deletes every other cache, so a bump also evicts stale shells
// left by older workers. (v1 -> v2: cache-first code serving meant the
// Dec 30, 2026 mobile-scroll fix never reached installed apps.)
var CACHE_NAME = 'quill-ledger-v2';

// Paths are resolved against the service worker's own scope, so this works
// both on GitHub Pages (scope /supreme-umbrella/) and when served from a
// local root (scope /).
var PRECACHE = [
  '',
  'index.html',
  'manifest.webmanifest',
  'assets/css/base.css',
  'assets/css/app.css',
  'assets/js/util.js',
  'assets/js/data/personas.js',
  'assets/js/data/lexicons.js',
  'assets/js/data/resources.js',
  'assets/js/core/store.js',
  'assets/js/core/brief.js',
  'assets/js/core/styles.js',
  'assets/js/core/analyzer.js',
  'assets/js/core/summarize.js',
  'assets/js/core/paraphrase.js',
  'assets/js/core/originality.js',
  'assets/js/core/citations.js',
  'assets/js/core/imagegen.js',
  'assets/js/core/export.js',
  'assets/js/ui/kit.js',
  'assets/js/ui/board.js',
  'assets/js/ui/editor.js',
  'assets/js/ui/tools.js',
  'assets/js/ui/backup.js',
  'assets/js/ui/resources.js',
  'assets/js/app.js',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png'
];

function scopeUrl(path) {
  return new URL(path, self.registration.scope).toString();
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        // cache: 'reload' bypasses the HTTP cache, so a new worker never
        // precaches stale copies of files that just changed on the server.
        return cache.addAll(PRECACHE.map(function (path) {
          return new Request(scopeUrl(path), { cache: 'reload' });
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Code files decide how the app behaves, so they must never be served
// stale while online. Everything else same-origin (icons and the like)
// can be served from cache and refreshed in the background.
function isCodeRequest(req, url) {
  if (req.mode === 'navigate') return true;
  if (req.destination === 'document' || req.destination === 'style' ||
      req.destination === 'script' || req.destination === 'manifest') {
    return true;
  }
  return /\.(html|css|js|webmanifest)$/.test(url.pathname) ||
    url.pathname.endsWith('/');
}

function cacheCopy(req, res) {
  if (res && res.ok && res.type === 'basic') {
    var copy = res.clone();
    caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
  }
  return res;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  // Only handle same-origin GET requests; everything else passes through.
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isCodeRequest(req, url)) {
    // Network-first: a deployed fix reaches installed users on the next
    // online open. Offline, fall back to the cached copy (the app shell
    // for navigations) so the desk still opens without a network.
    event.respondWith(
      fetch(req)
        .then(function (res) { return cacheCopy(req, res); })
        .catch(function () {
          return caches.match(req).then(function (cached) {
            if (cached) return cached;
            if (req.mode === 'navigate') {
              return caches.match(scopeUrl('index.html'));
            }
            return Response.error();
          });
        })
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  event.respondWith(
    caches.match(req).then(function (cached) {
      var network = fetch(req)
        .then(function (res) { return cacheCopy(req, res); })
        .catch(function () { return cached; });
      return cached || network;
    })
  );
});
