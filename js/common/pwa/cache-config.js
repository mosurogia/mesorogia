(function () {
  'use strict';

  var config = {
    version: '2026-12-11-test-sync-001',
    staticCacheName: 'mosurogia-test-static-2026-12-11-test-sync-001',
    runtimeCacheName: 'mosurogia-test-runtime-2026-12-11-test-sync-001',
    navigationNetworkTimeoutMs: 4000,
    assetNetworkTimeoutMs: 4000,
    appShell: [
      './img/mosurogia_favicon.ico',
      './manifest.webmanifest',
      './cards.html',
      './deckmaker.html',
      './app-home.html',
      './css/common.css?v=2026-12-09-app-home-site-ui-001',
      './css/app-home-matches.css?v=2026-12-09-app-home-site-ui-001',
      './js/common/pwa/app-home-matches.js?v=2026-12-09-app-pull-to-matches-001',
      './js/common/pwa/app-home.js?v=2026-12-09-app-pull-to-matches-001',
      './js/common/account/account-match-results.js?v=2026-12-09-app-pull-to-matches-001',
      './deck-post.html',
      './match-results.html',
      './tier.html',
      './info.html',
      './glossary.html',
      './profile-card.html',
      './img/profile-emblem.svg',
      './img/header_icon_6.webp',
      './img/header_icon_7.webp',
      './img/appicon_1024.webp',
      './img/appicon_192.webp',
      './img/appicon_512.webp',
      './public/cards_latest.json',
      './public/cards_latest.meta.json',
      './public/cards_versions.json',
      './public/card_adjustments.json',
      './public/card_image_versions.json',
      './public/cv.json',
      './public/environments.json',
      './public/home-data.json',
      './public/glossary.json',
      './public/packs.json'
    ],
    offlineFallbackPage: './app-home.html',
    cacheFirstExtensions: [
      '.png',
      '.jpg',
      '.jpeg',
      '.webp',
      '.svg',
      '.ico',
      '.woff',
      '.woff2'
    ],
    networkFirstExtensions: [
      '.json'
    ]
  };

  self.MESOROGIA_PWA_CACHE_CONFIG = config;
}());
