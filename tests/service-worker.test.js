/* Service worker cache-strategy tests.
 *
 * Regression for Dec 30, 2026: the worker precached the app shell under
 * 'quill-ledger-v1' and served CSS/JS cache-first forever, so the deployed
 * mobile-scroll fix never reached installed Android apps ("scroll kinda
 * works sometimes" — new HTML, stale CSS/JS). Code must be network-first
 * with a cache fallback for offline; static assets stale-while-revalidate.
 *
 * Pure Node: sw.js is loaded in a vm with mocked self/caches/fetch, so no
 * browser or network is needed. */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');
var { createSuite } = require('./harness');

var SCOPE = 'https://example.test/supreme-umbrella/';

function fakeResponse(body) {
  return {
    ok: true,
    type: 'basic',
    body: body,
    clone: function () { return fakeResponse(body); }
  };
}

function loadWorker(network) {
  var listeners = {};
  var store = new Map(); // url -> response
  var deleted = [];

  var cache = {
    addAll: function (requests) {
      requests.forEach(function (r) {
        store.set(typeof r === 'string' ? r : r.url, fakeResponse('precached'));
      });
      return Promise.resolve();
    },
    put: function (req, res) {
      store.set(typeof req === 'string' ? req : req.url, res);
      return Promise.resolve();
    }
  };

  var sandbox = {
    console: console,
    URL: URL,
    Promise: Promise,
    Response: { error: function () { return { ok: false, type: 'error', body: 'error' }; } },
    Request: function (url, opts) { this.url = url; this.cache = opts && opts.cache; },
    fetch: network,
    caches: {
      open: function () { return Promise.resolve(cache); },
      keys: function () { return Promise.resolve(['quill-ledger-v1', 'quill-ledger-v2']); },
      delete: function (k) { deleted.push(k); return Promise.resolve(true); },
      match: function (req) {
        return Promise.resolve(store.get(typeof req === 'string' ? req : req.url));
      }
    }
  };
  sandbox.self = {
    registration: { scope: SCOPE },
    location: { origin: 'https://example.test' },
    addEventListener: function (name, fn) { listeners[name] = fn; },
    skipWaiting: function () { return Promise.resolve(); },
    clients: { claim: function () { return Promise.resolve(); } }
  };
  sandbox.globalThis = sandbox;

  var code = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  vm.runInNewContext(code, sandbox);
  return { listeners: listeners, store: store, deleted: deleted, sandbox: sandbox };
}

function fetchEvent(worker, req) {
  var responded = null;
  worker.listeners.fetch({
    request: req,
    respondWith: function (p) { responded = p; }
  });
  return responded;
}

function req(urlPath, extra) {
  var r = { url: SCOPE + urlPath, method: 'GET', mode: 'cors', destination: '' };
  Object.assign(r, extra || {});
  return r;
}

async function run() {
  var t = createSuite('service-worker');

  await t.section('cache version bumped past the stale v1 shell', async function () {
    var code = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    t.ok(!/CACHE_NAME = 'quill-ledger-v1'/.test(code),
      'CACHE_NAME is no longer quill-ledger-v1');
    t.includes(code, "CACHE_NAME = 'quill-ledger-v2'", 'CACHE_NAME is quill-ledger-v2');
  });

  await t.section('code is network-first: deployed CSS/JS wins over cache', async function () {
    var worker = loadWorker(function () {
      return Promise.resolve(fakeResponse('fresh-from-network'));
    });
    worker.store.set(SCOPE + 'assets/css/app.css', fakeResponse('stale-cached'));
    worker.store.set(SCOPE + 'assets/js/app.js', fakeResponse('stale-cached'));

    var css = await fetchEvent(worker,
      req('assets/css/app.css', { destination: 'style' }));
    t.equal(css.body, 'fresh-from-network', 'CSS served from network, not stale cache');

    var js = await fetchEvent(worker,
      req('assets/js/app.js', { destination: 'script' }));
    t.equal(js.body, 'fresh-from-network', 'JS served from network, not stale cache');
  });

  await t.section('offline: code falls back to cache, navigation to shell', async function () {
    var worker = loadWorker(function () { return Promise.reject(new Error('offline')); });
    worker.store.set(SCOPE + 'assets/css/app.css', fakeResponse('cached-css'));
    worker.store.set(SCOPE + 'index.html', fakeResponse('cached-shell'));

    var css = await fetchEvent(worker,
      req('assets/css/app.css', { destination: 'style' }));
    t.equal(css.body, 'cached-css', 'offline CSS falls back to cache');

    var nav = await fetchEvent(worker,
      req('', { mode: 'navigate', destination: 'document' }));
    t.equal(nav.body, 'cached-shell', 'offline navigation falls back to cached index.html');
  });

  await t.section('static assets: stale-while-revalidate', async function () {
    var worker = loadWorker(function () {
      return Promise.resolve(fakeResponse('fresh-icon'));
    });
    worker.store.set(SCOPE + 'assets/icons/icon-192.png', fakeResponse('cached-icon'));
    var icon = await fetchEvent(worker,
      req('assets/icons/icon-192.png', { destination: 'image' }));
    t.equal(icon.body, 'cached-icon', 'icon served from cache immediately');
  });

  await t.section('activate evicts the old v1 cache', async function () {
    var worker = loadWorker(function () {
      return Promise.resolve(fakeResponse('x'));
    });
    var waited = null;
    worker.listeners.activate({ waitUntil: function (p) { waited = p; } });
    await waited;
    t.equal(worker.deleted.join(','), 'quill-ledger-v1',
      'only the stale v1 cache is deleted');
  });

  await t.section('non-GET and cross-origin pass through untouched', async function () {
    var worker = loadWorker(function () {
      return Promise.resolve(fakeResponse('x'));
    });
    var post = fetchEvent(worker, req('assets/js/app.js', { method: 'POST' }));
    t.equal(post, null, 'POST is not intercepted');
    var cross = fetchEvent(worker, {
      url: 'https://other.example/app.js', method: 'GET', mode: 'cors', destination: 'script'
    });
    t.equal(cross, null, 'cross-origin GET is not intercepted');
  });

  return t.summary();
}

if (require.main === module) {
  run().then(function (s) { process.exit(s.failed ? 1 : 0); });
}

module.exports = { name: 'service-worker', run: run };
