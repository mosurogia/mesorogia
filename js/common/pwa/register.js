(function () {
  'use strict';

  var CACHE_REPAIR_PREFIX = 'mesorogiaPwaCacheRepair';
  var LEGACY_OFFLINE_CACHE_NAME = 'mesorogia-runtime-offline-cards';

  function getConfig_() {
    return window.MESOROGIA_PWA_CACHE_CONFIG || {};
  }

  function getCurrentVersion_() {
    return String(getConfig_().version || 'unknown');
  }

  function getNamespace_() {
    return getConfig_().cacheNamespace || 'mesorogia-';
  }

  function isMesorogiaCache_(cacheName) {
    return String(cacheName || '').startsWith(getNamespace_());
  }

  function isCurrentManagedCache_(cacheName) {
    var config = getConfig_();
    return cacheName === config.staticCacheName || cacheName === config.runtimeCacheName ||
      cacheName === (config.offlineCardCacheName || 'mesorogia-offline-cards-v2');
  }

  function isRuntimeCache_(cacheName) {
    return String(cacheName || '').startsWith(getNamespace_() + 'runtime-') ||
      (getNamespace_() === 'mesorogia-' && cacheName === LEGACY_OFFLINE_CACHE_NAME);
  }

  function deleteCaches_(opts) {
    opts = opts || {};
    if (!window.caches || typeof window.caches.keys !== 'function') {
      return Promise.resolve({ deleted: 0 });
    }

    return window.caches.keys().then(function (cacheNames) {
      var targets = cacheNames.filter(function (cacheName) {
        if (cacheName === (getConfig_().offlineCardCacheName || 'mesorogia-offline-cards-v2')) return false;
        if (opts.keepRuntime && isRuntimeCache_(cacheName)) {
          return false;
        }

        if (opts.all) {
          return isMesorogiaCache_(cacheName);
        }

        return isMesorogiaCache_(cacheName) && !isCurrentManagedCache_(cacheName);
      });

      return Promise.all(targets.map(function (cacheName) {
        return window.caches.delete(cacheName);
      })).then(function () {
        return { deleted: targets.length };
      });
    });
  }

  function unregisterServiceWorkers_() {
    if (!navigator.serviceWorker || typeof navigator.serviceWorker.getRegistrations !== 'function') {
      return Promise.resolve();
    }

    return navigator.serviceWorker.getRegistrations().then(function (registrations) {
      var scope = new URL('./', window.location.href).href;
      return Promise.all(registrations.filter(function (registration) { return registration.scope === scope; }).map(function (registration) {
        return registration.unregister();
      }));
    });
  }

  function updateServiceWorkers_() {
    if (!navigator.serviceWorker || typeof navigator.serviceWorker.getRegistrations !== 'function') {
      return Promise.resolve();
    }

    return navigator.serviceWorker.getRegistrations().then(function (registrations) {
      var scope = new URL('./', window.location.href).href;
      return Promise.all(registrations.filter(function (registration) { return registration.scope === scope; }).map(function (registration) {
        if (!registration || typeof registration.update !== 'function') {
          return Promise.resolve();
        }

        return registration.update().catch(function () {
          return undefined;
        });
      }));
    });
  }

  function reloadWithCacheBust_() {
    var url = new URL(window.location.href);
    url.searchParams.set('cache_reset', String(Date.now()));
    window.location.replace(url.toString());
  }

  function repairAndReload_(opts) {
    opts = opts || {};
    var version = getCurrentVersion_();
    var markerKey = CACHE_REPAIR_PREFIX + ':' + getNamespace_() + ':' + version;

    try {
      localStorage.setItem(markerKey, String(Date.now()));
    } catch (_) {}

    return updateServiceWorkers_().then(function () {
      return deleteCaches_({ all: !!opts.all, keepRuntime: !!opts.keepRuntime });
    }).then(function () {
      if (opts.unregister) {
        return unregisterServiceWorkers_();
      }
      return undefined;
    }).then(function () {
      reloadWithCacheBust_();
    });
  }

  function autoRepairOldCaches_() {
    var version = getCurrentVersion_();
    var markerKey = CACHE_REPAIR_PREFIX + ':' + getNamespace_() + ':' + version;

    try {
      if (localStorage.getItem(markerKey)) {
        return Promise.resolve();
      }
    } catch (_) {}

    return deleteCaches_({ all: false }).then(function () {
      try {
        localStorage.setItem(markerKey, String(Date.now()));
      } catch (_) {}
    }).catch(function (error) {
      console.warn('PWAキャッシュの更新処理に失敗しました。', error);
    });
  }

  window.MesorogiaPwaMaintenance = {
    repairAndReload: function () {
      return repairAndReload_({ all: true, unregister: true });
    },
    clearOldCaches: function () {
      return deleteCaches_({ all: false });
    }
  };

  if (!('serviceWorker' in navigator)) {
    return;
  }

  var host = window.location.hostname;
  var isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '::1';

  if (isLocalDev) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.getRegistrations().then(function (registrations) {
        registrations.filter(function (registration) { return registration.scope === new URL('./', window.location.href).href; }).forEach(function (registration) {
          registration.unregister();
        });
      });

      if (window.caches && typeof window.caches.keys === 'function') {
        window.caches.keys().then(function (cacheNames) {
          cacheNames.forEach(function (cacheName) {
            if (isMesorogiaCache_(cacheName) && cacheName !== (getConfig_().offlineCardCacheName || 'mesorogia-offline-cards-v2')) {
              window.caches.delete(cacheName);
            }
          });
        });
      }
    });
    return;
  }

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (registration) {
      registration.update().catch(function () {}).then(function () {
        return autoRepairOldCaches_();
      });
    }).catch(function (error) {
      console.warn('Service Workerの登録に失敗しました。', error);
    });
  });
}());
