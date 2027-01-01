(function () {
  'use strict';

  const STORAGE_KEY = 'mesorogiaOfflineCards:status';
  const FORMAT_VERSION = 2;
  const CARD_JSON_URL = './public/cards_latest.json';
  const IMAGE_VERSIONS_URL = './public/card_image_versions.json';
  const PAIR_SNAPSHOT_URL = './__mesorogia_saved_card_pair__';
  const DATA_URLS = [
    './public/cards_latest.meta.json',
    './public/cards_versions.json',
    './public/packs.json',
    './public/cv.json',
    './public/environments.json',
    './public/card_adjustments.json',
  ];
  const OFFLINE_PAGES = ['./app-home.html', './info.html', './cards.html', './deckmaker.html'];
  const DEFAULT_CACHE_NAME = 'mesorogia-offline-cards-v2';
  const SAVE_HEADER = 'X-Mesorogia-Offline-Save';
  const FALLBACK_IMAGE = './img/cards/00000.webp';
  const MAX_PARALLEL = 5;
  let activeSave = null;

  function getCacheName_() {
    return window.MESOROGIA_PWA_CACHE_CONFIG?.offlineCardCacheName || DEFAULT_CACHE_NAME;
  }

  function normalizeUrl_(url) {
    return new URL(url, window.location.href).href;
  }

  function getStatusKey_() {
    return window.MESOROGIA_PWA_CACHE_CONFIG?.offlineCardStatusKey || STORAGE_KEY;
  }

  function readStatus_() {
    try { return JSON.parse(localStorage.getItem(getStatusKey_()) || '{}') || {}; }
    catch (_) { return {}; }
  }

  function getStatus_() {
    const status = readStatus_();
    // 旧方式の保存済み表示や中断した処理を、そのまま成功扱いしない。
    if ((status.state === 'saved' && status.formatVersion !== FORMAT_VERSION) ||
        (status.state === 'saving' && !activeSave)) {
      return Object.assign({}, status, { state: 'outdated' });
    }
    return status;
  }

  function writeStatus_(status) {
    const next = Object.assign({ formatVersion: FORMAT_VERSION }, status);
    try { localStorage.setItem(getStatusKey_(), JSON.stringify(next)); } catch (_) {}
    return next;
  }

  function clearStatus_() {
    try { localStorage.removeItem(getStatusKey_()); } catch (_) {}
    dispatchProgress_({});
  }

  function dispatchProgress_(detail) {
    window.dispatchEvent(new CustomEvent('offline-cards:progress', { detail }));
  }

  async function fetchForCache_(url) {
    // サービスワーカーの古いキャッシュを保存成功と誤判定しない。
    const request = new Request(normalizeUrl_(url));
    const response = await fetch(new Request(request, { cache: 'reload', headers: { [SAVE_HEADER]: '1' } }));
    if (!response || !response.ok) throw new Error(`HTTP ${response?.status || 0}`);
    return { request, response };
  }

  async function putUrl_(cache, url, reuse = false) {
    const request = new Request(normalizeUrl_(url));
    if (reuse) {
      const saved = await cache.match(request);
      if (saved?.ok) return saved;
    }
    const result = await fetchForCache_(url);
    await cache.put(result.request, result.response.clone());
    return result.response;
  }

  function buildCardImageUrls_(cards, versions) {
    const seen = new Set();
    const urls = [];
    for (const card of cards) {
      const cd = String(card?.cd || '').trim().padStart(5, '0');
      if (!/^\d{5}$/.test(cd) || cd === '00000' || seen.has(cd)) continue;
      seen.add(cd);
      const hash = String(versions?.[cd]?.current?.sha256 || '');
      const path = `./img/cards/${cd}.webp`;
      // 図鑑の card-core.js と同じ画像版URLを保存する。
      urls.push({ url: /^[a-f0-9]{64}$/i.test(hash) ? `${path}?v=${hash.slice(0, 16)}` : path, reuse: !!hash });
    }
    return urls;
  }

  function collectPageAssets_(html, pageUrl) {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const ownOrigin = window.location.origin;
    const scope = new URL('./', window.location.href).pathname;
    const assets = [];
    parsed.querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="manifest"][href]').forEach((el) => {
      const src = el.getAttribute('src') || el.getAttribute('href');
      if (!src) return;
      const url = new URL(src, normalizeUrl_(pageUrl));
      if (url.origin === ownOrigin && url.pathname.startsWith(scope)) assets.push(url.href);
    });
    return assets;
  }

  // データと画像版の組を一括で保存し、途中で閉じても前の組を維持する。
  async function putPairSnapshot_(cache, cardResponse, manifestResponse) {
    const [cards, manifest] = await Promise.all([cardResponse.clone().text(), manifestResponse.clone().text()]);
    const cardList = JSON.parse(cards), imageVersions = JSON.parse(manifest);
    if (!Array.isArray(cardList) || !cardList.length || !imageVersions?.cards) throw new Error('カードデータまたは画像版情報が不正です。');
    const sourceTime = Math.min(...[cardResponse, manifestResponse].map(r => Date.parse(r.headers.get('date') || r.headers.get('last-modified') || '') || 0));
    await cache.put(normalizeUrl_(PAIR_SNAPSHOT_URL), new Response(JSON.stringify({ cards, manifest, checkedAt: Date.now(), sourceTime }), { headers: { 'Content-Type': 'application/json' } }));
  }

  async function preserveLegacyPair_(cache) {
    if (await cache.match(normalizeUrl_(PAIR_SNAPSHOT_URL))) return;
    const [cards, manifest] = await Promise.all([cache.match(normalizeUrl_(CARD_JSON_URL)), cache.match(normalizeUrl_(IMAGE_VERSIONS_URL))]);
    if (cards?.ok && manifest?.ok) await putPairSnapshot_(cache, cards, manifest);
  }

  async function saveBatch_(opts) {
    if (!window.caches || typeof fetch !== 'function') {
      throw new Error('このブラウザではカードデータを保存できません');
    }
    const cacheName = getCacheName_();
    const startedAt = opts.startedAt;
    let cache;
    let savedCount = 0, failedCount = 0, total = 0;
    const notify = () => {
      const detail = writeStatus_({ state: 'saving', startedAt, savedCount, failedCount, total, cacheName });
      opts.onProgress?.(detail);
      dispatchProgress_(detail);
    };
    notify();

    try {
      cache = await caches.open(cacheName);
      await preserveLegacyPair_(cache);
      // 画像版台帳を先に取得して、全カードの保存キーを決める。
      const [cardResult, versionResult] = await Promise.all([
        fetchForCache_(CARD_JSON_URL), fetchForCache_(IMAGE_VERSIONS_URL),
      ]);
      const [cards, manifest] = await Promise.all([
        cardResult.response.clone().json(), versionResult.response.clone().json(),
      ]);
      if (!Array.isArray(cards) || !cards.length || !manifest?.cards) throw new Error('カードデータまたは画像版情報が不正です。');
      // 画像まで保存できてからデータと画像版台帳を差し替える。

      // 保存した端末で未訪問の図鑑・デッキメーカーもオフラインで起動できるようにする。
      const shellAssets = new Set();
      for (const page of OFFLINE_PAGES) {
        try {
          const res = await putUrl_(cache, page);
          collectPageAssets_(await res.text(), page).forEach(url => shellAssets.add(url));
          savedCount += 1;
        } catch (err) {
          failedCount += 1;
          console.warn('[offline-cards] ページ保存失敗:', page, err);
        }
      }
      // デッキメーカーのローダーが動的に読むファイルも、実際と同じ版付きURLで保存する。
      for (const item of window.MESOROGIA_PWA_CACHE_CONFIG?.deckmakerScripts || []) {
        shellAssets.add(normalizeUrl_(`./js/pages/deckmaker/${item.file}?v=${encodeURIComponent(item.version)}`));
      }
      const targets = [
        ...DATA_URLS.map(url => ({ url, reuse: false })),
        { url: FALLBACK_IMAGE, reuse: true },
        ...buildCardImageUrls_(cards, manifest.cards),
        ...Array.from(shellAssets, url => ({ url, reuse: false })),
      ];
      // 同じURLを二重に取得しない。
      const unique = Array.from(new Map(targets.map(item => [normalizeUrl_(item.url), item])).values());
      total = 2 + savedCount + failedCount + unique.length;
      notify();
      let next = 0;
      async function worker() {
        while (next < unique.length) {
          const item = unique[next++];
          try {
            await putUrl_(cache, item.url, item.reuse);
            savedCount += 1;
          } catch (err) {
            failedCount += 1;
            console.warn('[offline-cards] 保存失敗:', item.url, err);
          }
          notify();
        }
      }
      await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, unique.length) }, worker));

      // 完全に保存できたときだけ、専用キャッシュの古い画像版を整理する。
      if (!failedCount) {
        await putPairSnapshot_(cache, cardResult.response, versionResult.response);
        await cache.put(cardResult.request, cardResult.response);
        await cache.put(versionResult.request, versionResult.response);
        savedCount += 2;
        navigator.serviceWorker?.controller?.postMessage({ type: 'MESOROGIA_OFFLINE_CARDS_SAVED' });
        const currentUrls = new Set(unique.map(item => normalizeUrl_(item.url)));
        for (const key of await cache.keys()) {
          if (/\/img\/cards\/\d{5}\.webp$/.test(new URL(key.url).pathname) && !currentUrls.has(key.url)) {
            await cache.delete(key);
          }
        }
      }
      if (failedCount) failedCount += 2;
      const status = writeStatus_({ state: 'saved', startedAt, savedAt: new Date().toISOString(), savedCount, failedCount, total, cacheName });
      dispatchProgress_(status);
      return status;
    } catch (err) {
      const status = writeStatus_({ state: 'failed', startedAt, failedAt: new Date().toISOString(), savedCount, failedCount, total, cacheName, error: err?.message || String(err) });
      dispatchProgress_(status);
      throw err;
    }
  }

  function save_(opts = {}) {
    if (activeSave) return activeSave;
    const startedAt = new Date().toISOString();
    writeStatus_({ state: 'saving', startedAt, savedCount: 0, failedCount: 0, total: 0, cacheName: getCacheName_() });
    activeSave = Promise.resolve().then(() => saveBatch_({ ...opts, startedAt })).finally(() => { activeSave = null; });
    return activeSave;
  }

  async function checkStatus_() {
    const status = getStatus_();
    if (status.state !== 'saved' || activeSave) return status;
    try {
      if (!window.caches || !await caches.has(getCacheName_())) return { ...status, state: 'outdated' };
      const cache = await caches.open(getCacheName_());
      const [cardResponse, manifestResponse, keys] = await Promise.all([
        cache.match(normalizeUrl_(CARD_JSON_URL)), cache.match(normalizeUrl_(IMAGE_VERSIONS_URL)), cache.keys(),
      ]);
      if (!cardResponse || !manifestResponse || keys.length < status.savedCount) {
        return { ...status, state: 'outdated' };
      }
      if (!status.failedCount) {
        const [cards, manifest] = await Promise.all([cardResponse.json(), manifestResponse.json()]);
        const cachedUrls = new Set(keys.map(key => key.url));
        if (buildCardImageUrls_(cards, manifest.cards).some(item => !cachedUrls.has(normalizeUrl_(item.url)))) {
          return { ...status, state: 'outdated' };
        }
      }
    } catch (_) { return { ...status, state: 'outdated' }; }
    return activeSave ? getStatus_() : status;
  }

  async function clear_() {
    if (activeSave) throw new Error('カードデータの保存中です。');
    // 手動保存専用のキャッシュだけ削除し、通常のアプリキャッシュは残す。
    if (window.caches) await caches.delete(getCacheName_());
    clearStatus_();
    return {};
  }

  window.MesorogiaOfflineCards = { clear: clear_, save: save_, getStatus: getStatus_, checkStatus: checkStatus_ };
}());
