var SW_BUILD_VERSION = '2026-12-31-app-launch-001';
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
    event.respondWith(networkFirst(event.request, true, config.navigationNetworkTimeoutMs, { useCacheOnTimeout: false }));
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
    event.respondWith(networkFirst(event.request, false, config.assetNetworkTimeoutMs, { useCacheOnTimeout: false }));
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

  if (isCardDataJson(requestUrl)) {
    event.respondWith(networkFirst(event.request, false));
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
