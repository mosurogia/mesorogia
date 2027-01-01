var SW_BUILD_VERSION = '2027-01-01-app-dashboard-021';
importScripts('./js/common/pwa/cache-config.js?v=' + SW_BUILD_VERSION);

var config = self.MESOROGIA_PWA_CACHE_CONFIG;
var staticCacheName = config.staticCacheName;
var runtimeCacheName = config.runtimeCacheName;
var offlineCardCacheName = config.offlineCardCacheName;
var cacheNamespace = config.cacheNamespace || 'mesorogia-';
var managedCacheNames = [staticCacheName, runtimeCacheName];
var isLocalDev = self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1' ||
  self.location.hostname === '::1';

self.addEventListener('install', function (event) {
  if (isLocalDev) {
    self.skipWaiting();
    return;
  }

  event.waitUntil(
    caches.open(staticCacheName).then(function (cache) {
      return cache.addAll(config.appShell);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  if (isLocalDev) {
    event.waitUntil(
      caches.keys().then(function (cacheNames) {
        return Promise.all(
          cacheNames.map(function (cacheName) {
            if (cacheName.indexOf(cacheNamespace) === 0 && cacheName !== offlineCardCacheName) {
              return caches.delete(cacheName);
            }
            return Promise.resolve();
          })
        );
      }).then(function () {
        return self.clients.claim();
      })
    );
    return;
  }

  event.waitUntil(
    caches.keys().then(function (cacheNames) {
      return Promise.all(
        cacheNames.map(function (cacheName) {
          if (cacheName.indexOf(cacheNamespace + 'static-') === 0 && cacheName !== staticCacheName) {
            return caches.delete(cacheName);
          }
          if (cacheName.indexOf(cacheNamespace + 'runtime-') === 0 && cacheName !== runtimeCacheName) {
            return caches.delete(cacheName);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return caches.open(runtimeCacheName).then(function (cache) {
        return cache.keys().then(function (keys) {
          return Promise.all(keys.filter(function (key) {
            return new URL(key.url).pathname.endsWith('/__mesorogia_card_pair__') && key.url !== cardPairKey();
          }).map(function (key) { return cache.delete(key); }));
        });
      }).catch(function () {});
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  if (isLocalDev) {
    return;
  }

  if (event.request.method !== 'GET') {
    return;
  }

  var requestUrl;
  try {
    requestUrl = new URL(event.request.url);
  } catch (_) {
    return;
  }

  if (requestUrl.protocol !== 'http:' && requestUrl.protocol !== 'https:') {
    return;
  }

  // 明示的なオフライン保存ではネットワークの最新応答を取得する。
  if (requestUrl.origin === self.location.origin && event.request.headers.get('X-Mesorogia-Offline-Save') === '1') {
    event.respondWith(fetch(event.request));
    return;
  }

  if (event.request.mode === 'navigate') {
    // 更新されたシェルは Service Worker のインストール時に一式入れ替える。
    event.respondWith(navigateWithShell(event.request, requestUrl));
    return;
  }

  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  if (shouldUseNetworkOnly(requestUrl)) {
    event.respondWith(networkFirst(event.request, true, config.navigationNetworkTimeoutMs, { useCacheOnTimeout: false }));
    return;
  }

  if (shouldUseNetworkFirstAsset(requestUrl)) {
    // 版番号付きの JS/CSS は同じ URL の更新を待たない。
    event.respondWith(requestUrl.searchParams.has('v') && isInScope(requestUrl)
      ? versionedShellAsset(event.request)
      : networkFirst(event.request, false, config.assetNetworkTimeoutMs, { useCacheOnTimeout: false }));
    return;
  }

  if (isCardImage(requestUrl)) {
    if (/\/img\/\d{5}\.webp$/.test(requestUrl.pathname)) {
      requestUrl.pathname = requestUrl.pathname.replace(/\/img\/(\d{5}\.webp)$/, '/img/cards/$1');
    }
    var currentRequest = new Request(requestUrl.href, { credentials: event.request.credentials });
    // 画像版が同一のハッシュなら、保存済みの画像を即時利用する。
    if (/^[0-9a-f]{16}$/i.test(requestUrl.searchParams.get('v') || '')) {
      event.respondWith(versionedCardImage(currentRequest));
    } else {
      event.respondWith(staleWhileRevalidate(currentRequest).then(function (response) {
        return response && response.ok ? response : savedUnversionedImage(currentRequest);
      }));
    }
    return;
  }

  if (isInScope(requestUrl) && isCardDataJson(requestUrl)) {
    // 最新カードと画像版台帳は同じスナップショットから返す。
    if (isCardPairUrl(requestUrl)) {
      respondWithCardPair(event, requestUrl);
    } else {
      respondWithCachedPublicData(event, requestUrl);
    }
    return;
  }

  if (shouldUseCacheFirst(requestUrl)) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  if (shouldUseNetworkFirst(requestUrl)) {
    event.respondWith(networkFirst(event.request, false));
    return;
  }

  event.respondWith(networkFirst(event.request, false));
});

// HTML と版付きアセットは現在のシェルを優先する。外部 API や認証ページは対象外。
function isInScope(url) {
  var scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
}

function navigateWithShell(request, url) {
  var scope = new URL(self.registration.scope);
  var page = isInScope(url) ? url.pathname.slice(scope.pathname.length) || 'index.html' : '';
  if (!url.searchParams.has('cache_reset') && config.currentShellPages.indexOf(page) >= 0) {
    return caches.open(staticCacheName).then(function (cache) {
      return cache.match(new URL(page, scope.href).href);
    }).catch(function () { return undefined; }).then(function (cached) {
      return cached && cached.ok ? cached : networkFirst(request, true, config.navigationNetworkTimeoutMs);
    });
  }
  return networkFirst(request, true, config.navigationNetworkTimeoutMs);
}

function versionedShellAsset(request) {
  return caches.open(staticCacheName).then(function (cache) { return cache.match(request); })
    .then(function (cached) {
      return cached || caches.open(runtimeCacheName).then(function (cache) { return cache.match(request); });
    }).catch(function () { return undefined; }).then(function (cached) {
      return cached && cached.ok ? cached : networkFirst(request, false, config.assetNetworkTimeoutMs);
    });
}

// カードデータと画像版台帳は一つのキャッシュ項目として保存する。
var CARD_PAIR_PATHS = ['public/cards_latest.json', 'public/card_image_versions.json'];
var CARD_PAIR_REFRESH_MS = 60000;
var cardPairRefreshPromise = null;
var cardPairLastAttempt = 0;
var cardPairByClient = new Map();
var publicDataRefreshes = new Map();
var publicDataLastAttempt = new Map();

function isCardPairUrl(url) {
  return CARD_PAIR_PATHS.some(function (path) { return url.pathname === new URL(path, self.registration.scope).pathname; });
}
function cardPairKey() {
  return new URL('./__mesorogia_card_pair__?v=' + encodeURIComponent(SW_BUILD_VERSION), self.registration.scope).href;
}
function canonicalDataUrl(url) {
  return new URL(url.pathname, url.origin).href;
}
function validCardPair(cardsText, manifestText) {
  try {
    var cards = JSON.parse(cardsText), manifest = JSON.parse(manifestText);
    return Array.isArray(cards) && cards.some(function (card) { return card && card.is_latest === true; }) &&
      !!manifest && !!manifest.cards && Object.keys(manifest.cards).length > 0;
  } catch (_) { return false; }
}
function readCardPairFromCache(cacheName) {
  return caches.has(cacheName).then(function (exists) {
    if (!exists) return null;
    return caches.open(cacheName).then(function (cache) {
      var savedSnapshot = cacheName === offlineCardCacheName
        ? cache.match(new URL('./__mesorogia_saved_card_pair__', self.registration.scope).href).then(function (response) { return response && response.ok ? response.json() : null; }).catch(function () { return null; })
        : Promise.resolve(null);
      return savedSnapshot.then(function (snapshot) {
        if (snapshot && validCardPair(snapshot.cards, snapshot.manifest)) return snapshot;
        return Promise.all(CARD_PAIR_PATHS.map(function (path) { return cache.match(new URL(path, self.registration.scope).href); }));
      });
    }).then(function (responses) {
      if (!Array.isArray(responses)) return responses;
      if (!responses.every(function (r) { return r && r.ok; })) return null;
      var time = Math.min.apply(null, responses.map(function (r) {
        return Date.parse(r.headers.get('date') || r.headers.get('last-modified') || '') || 0;
      }));
      return Promise.all(responses.map(function (r) { return r.text(); })).then(function (texts) {
        return validCardPair(texts[0], texts[1]) ? { cards: texts[0], manifest: texts[1], checkedAt: 0, sourceTime: time } : null;
      });
    });
  }).catch(function () { return null; });
}
function readRuntimeCardPair() {
  return caches.open(runtimeCacheName).then(function (cache) { return cache.match(cardPairKey()); })
    .then(function (response) { return response && response.ok ? response.json() : null; })
    .then(function (pair) { return pair && validCardPair(pair.cards, pair.manifest) ? pair : null; })
    .catch(function () { return null; });
}
function writeRuntimeCardPair(pair) {
  return caches.open(runtimeCacheName).then(function (cache) {
    return cache.put(cardPairKey(), new Response(JSON.stringify(pair), { headers: { 'Content-Type': 'application/json' } }));
  });
}
function onlineCardPair() {
  return readRuntimeCardPair().then(function (runtime) {
    if (runtime) return runtime;
    return Promise.all([readCardPairFromCache(staticCacheName), readCardPairFromCache(offlineCardCacheName)]).then(function (pairs) {
      var current = pairs[0], saved = pairs[1];
      return saved && (!current || saved.sourceTime > current.sourceTime) ? saved : current || saved;
    });
  });
}
function currentCardPair() {
  // オフライン保存済みの端末は、切断時に保存画像と一致するカードデータを使う。
  if (self.navigator && self.navigator.onLine === false) {
    return readCardPairFromCache(offlineCardCacheName).then(function (saved) { return saved || onlineCardPair(); });
  }
  return onlineCardPair();
}
function fetchPublicJson(url) {
  // 通信が途切れても、裏側の更新処理を長時間残さない。
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, 15000);
  return fetch(new Request(url, { cache: 'no-cache', signal: controller.signal })).then(function (response) {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.text();
  }).finally(function () { clearTimeout(timer); });
}
function refreshCardPair(force) {
  if (cardPairRefreshPromise) return cardPairRefreshPromise;
  if (!force && (self.navigator && self.navigator.onLine === false || Date.now() - cardPairLastAttempt < CARD_PAIR_REFRESH_MS)) return Promise.resolve(null);
  cardPairLastAttempt = Date.now();
  cardPairRefreshPromise = (force ? Promise.resolve(null) : readRuntimeCardPair()).then(function (old) {
    if (!force && old && Date.now() - old.checkedAt < CARD_PAIR_REFRESH_MS) return old;
    return Promise.all(CARD_PAIR_PATHS.map(function (path) { return fetchPublicJson(new URL(path, self.registration.scope).href); })).then(function (texts) {
      if (!validCardPair(texts[0], texts[1])) throw new Error('カードデータまたは画像台帳が不正です');
      var pair = { cards: texts[0], manifest: texts[1], checkedAt: Date.now(), sourceTime: Date.now() };
      return writeRuntimeCardPair(pair).catch(function () {}).then(function () { return pair; });
    });
  }).catch(function () { return null; }).finally(function () { cardPairRefreshPromise = null; });
  return cardPairRefreshPromise;
}
function respondWithCardPair(event, url) {
  // 同じページの同時要求は同じスナップショットを参照する。
  var id = event.clientId || '__anonymous__';
  var now = Date.now();
  cardPairByClient.forEach(function (item, key) { if (now - item.createdAt > 10000) cardPairByClient.delete(key); });
  var entry = cardPairByClient.get(id);
  if (!entry) {
    entry = { createdAt: now, promise: currentCardPair().then(function (cached) { return cached || refreshCardPair(true); }) };
    cardPairByClient.set(id, entry);
  }
  var pair = entry.promise;
  event.respondWith(pair.then(function (snapshot) {
    if (!snapshot) return Response.error();
    var text = url.pathname.endsWith('/cards_latest.json') ? snapshot.cards : snapshot.manifest;
    return new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }));
  event.waitUntil(pair.then(function (snapshot) { return snapshot ? refreshCardPair(false) : undefined; }).catch(function () {}));
}

// 手動保存が完了した場合はオンライン側も同じ版にする。途中の保存は採用しない。
self.addEventListener('message', function (event) {
  if (event.data?.type !== 'MESOROGIA_OFFLINE_CARDS_SAVED' || !event.source || !event.source.url || !isInScope(new URL(event.source.url))) return;
  event.waitUntil(Promise.resolve(cardPairRefreshPromise).catch(function () {}).then(function () {
    return readCardPairFromCache(offlineCardCacheName);
  }).then(function (pair) {
    if (!pair) return;
    pair.checkedAt = Date.now();
    cardPairLastAttempt = pair.checkedAt;
    cardPairByClient.clear();
    return writeRuntimeCardPair(pair);
  }).catch(function () {}));
});

function refreshPublicData(url, force) {
  if (publicDataRefreshes.has(url)) return publicDataRefreshes.get(url);
  if (!force && (self.navigator && self.navigator.onLine === false || Date.now() - (publicDataLastAttempt.get(url) || 0) < CARD_PAIR_REFRESH_MS)) return Promise.resolve(null);
  publicDataLastAttempt.set(url, Date.now());
  var request = fetchPublicJson(url).then(function (text) {
    var parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('JSON の形式が不正です');
    var response = new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    return putRuntimeCache(url, response);
  }).catch(function () { return null; }).finally(function () { publicDataRefreshes.delete(url); });
  publicDataRefreshes.set(url, request);
  return request;
}
function respondWithCachedPublicData(event, url) {
  var key = canonicalDataUrl(url);
  var initial = caches.open(runtimeCacheName).then(function (cache) { return cache.match(key); }).then(function (cached) {
    if (cached && cached.ok) return cached;
    return caches.open(staticCacheName).then(function (cache) { return cache.match(key); }).then(function (current) { return current || savedCardMatch(key); });
  }).catch(function () { return undefined; });
  event.respondWith(initial.then(function (cached) { return cached || refreshPublicData(key, true).then(function (response) { return response ? response.clone() : Response.error(); }); }));
  event.waitUntil(initial.then(function (cached) { return cached ? refreshPublicData(key, false) : undefined; }).catch(function () {}));
}

function shouldUseCacheFirst(url) {
  return config.cacheFirstExtensions.some(function (extension) {
    return url.pathname.endsWith(extension);
  });
}

function shouldUseNetworkOnly(url) {
  return /\.html$/.test(url.pathname);
}

function shouldUseNetworkFirstAsset(url) {
  return /\.(?:css|js)$/.test(url.pathname);
}

function isCardDataJson(url) {
  return /\/public\/(?:cards_latest|cards_latest\.meta|cards_versions|card_image_versions|card_adjustments|packs|cv|environments|home-data)\.json$/.test(url.pathname);
}

function isCardImage(url) {
  return /\/img\/(?:cards\/)?\d{5}\.webp$/.test(url.pathname);
}

function shouldUseNetworkFirst(url) {
  return config.networkFirstExtensions.some(function (extension) {
    return url.pathname.endsWith(extension);
  });
}

function networkOnly(request) {
  return fetch(new Request(request, { cache: 'reload' }));
}

function cacheFirst(request) {
  return caches.match(request).then(function (cachedResponse) {
    if (cachedResponse) {
      return cachedResponse;
    }

    return fetch(request).then(function (networkResponse) {
      return putRuntimeCache(request, networkResponse);
    });
  });
}

// 手動保存専用キャッシュは、保存画像の版を厳密に照合する。
function savedCardMatch(request) {
  if (!offlineCardCacheName) return Promise.resolve(undefined);
  return caches.has(offlineCardCacheName).then(function (exists) {
    return exists ? caches.open(offlineCardCacheName).then(function (cache) { return cache.match(request); }) : undefined;
  });
}

function versionedCardImage(request) {
  return savedCardMatch(request).then(function (saved) {
    return saved || caches.match(request);
  }).then(function (cached) {
    if (cached && cached.ok) return cached;
    return fetch(request).then(function (response) { return putRuntimeCache(request, response); });
  }).catch(function () { return Response.error(); });
}

function savedUnversionedImage(request) {
  var url = new URL(request.url);
  var match = url.pathname.match(/\/img\/cards\/(\d{5})\.webp$/);
  return savedCardMatch(new URL('./public/card_image_versions.json', self.registration.scope).href).then(function (response) {
    if (!response || !match) return undefined;
    return response.json().then(function (manifest) {
      var hash = manifest.cards && manifest.cards[match[1]] && manifest.cards[match[1]].current && manifest.cards[match[1]].current.sha256;
      if (!hash) return savedCardMatch(request);
      url.search = '?v=' + hash.slice(0, 16);
      return savedCardMatch(url.href);
    });
  }).then(function (cached) { return cached || Response.error(); }).catch(function () { return Response.error(); });
}

function offlineFallbackMatch(request) {
  var requestUrl = new URL(request.url);
  var scopeUrl = new URL(self.registration.scope);
  var page = requestUrl.pathname.startsWith(scopeUrl.pathname) ?
    requestUrl.pathname.slice(scopeUrl.pathname.length) || 'index.html' : '';
  // 旧保存HTMLでは移行処理やホーム導線が欠けるため、現行の起動シェルを優先する。
  if (requestUrl.origin === scopeUrl.origin && config.currentShellPages.indexOf(page) >= 0) {
    var canonicalPage = new URL(page, scopeUrl).href;
    return caches.open(staticCacheName).then(function (cache) {
      return cache.match(canonicalPage);
    }).then(function (current) {
      return current || savedCardMatch(request).then(function (saved) {
        return saved || savedCardMatch(canonicalPage).then(function (canonical) {
          return canonical || caches.match(request);
        });
      });
    });
  }
  return savedCardMatch(request).then(function (saved) {
    if (saved) return saved;
    var url = new URL(request.url);
    if (url.origin === self.location.origin &&
        (isCardDataJson(url) || /\.html$/.test(url.pathname))) {
      url.search = '';
      return savedCardMatch(url.href).then(function (canonical) {
        return canonical || caches.match(request).then(function (exact) { return exact || caches.match(url.href); });
      });
    }
    return caches.match(request);
  });
}

function staleWhileRevalidate(request) {
  var fetchPromise = fetch(request).then(function (networkResponse) {
    return putRuntimeCache(request, networkResponse);
  }).catch(function () {
    return undefined;
  });

  return caches.match(request).then(function (cachedResponse) {
    return cachedResponse || fetchPromise;
  });
}

function networkFirst(request, useFallbackPage, timeoutMs, opts) {
  opts = opts || {};
  var useCacheOnTimeout = opts.useCacheOnTimeout !== false;
  var fetchPromise = fetch(request).then(function (networkResponse) {
    return putRuntimeCache(request, networkResponse);
  });

  if (!timeoutMs || timeoutMs <= 0) {
    return fetchPromise.catch(function () {
      return offlineFallbackMatch(request).then(function (cachedResponse) {
        if (cachedResponse) {
          return cachedResponse;
        }

        if (useFallbackPage) {
          return caches.match(config.offlineFallbackPage);
        }

        return undefined;
      });
    });
  }

  var timeoutPromise = new Promise(function (resolve) {
    setTimeout(function () {
      resolve('__mesorogia_network_timeout__');
    }, timeoutMs);
  });

  return Promise.race([fetchPromise, timeoutPromise]).then(function (response) {
    if (response !== '__mesorogia_network_timeout__') {
      return response;
    }

    if (!useCacheOnTimeout) {
      return fetchPromise.catch(function () {
        return offlineFallbackMatch(request).then(function (cachedResponse) {
          if (cachedResponse) {
            return cachedResponse;
          }

          if (useFallbackPage) {
            return caches.match(config.offlineFallbackPage);
          }

          return undefined;
        });
      });
    }

    return offlineFallbackMatch(request).then(function (cachedResponse) {
      if (cachedResponse) {
        return cachedResponse;
      }

      if (useFallbackPage) {
        return caches.match(config.offlineFallbackPage).then(function (fallbackResponse) {
          return fallbackResponse || fetchPromise;
        });
      }

      return fetchPromise;
    });
  }).catch(function () {
    return offlineFallbackMatch(request).then(function (cachedResponse) {
      if (cachedResponse) {
        return cachedResponse;
      }

      if (useFallbackPage) {
        return caches.match(config.offlineFallbackPage);
      }

      return undefined;
    });
  });
}

function putRuntimeCache(request, response) {
  if (!response || response.status !== 200) {
    return response;
  }

  return caches.open(runtimeCacheName).then(function (cache) {
    return cache.put(request, response.clone()).catch(function () {
      return undefined;
    }).then(function () {
      return response;
    });
  });
}
