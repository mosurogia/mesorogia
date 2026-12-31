(function () {
  'use strict';

  // 同一ホストにあるテスト版から本番のキャッシュを削除しない。
  var isDemo = /^\/mesorogia(?:\/|$)/.test(self.location.pathname);
  var namespace = isDemo ? 'mosurogia-demo-' : 'mesorogia-';
  var buildVersion = '2026-12-31-offline-cards-002';
  var config = {
    version: buildVersion,
    cacheNamespace: namespace,
    staticCacheName: namespace + 'static-' + buildVersion,
    offlineCardCacheName: namespace + 'offline-cards-v2',
    offlineCardStatusKey: isDemo ? 'mosurogiaDemoOfflineCards:status' : 'mesorogiaOfflineCards:status',
    runtimeCacheName: namespace + 'runtime-2026-12-08-sidebar-tools-001',
    // デッキメーカーの動的読込順と画像保存時のオフライン依存を共通化する。
    deckmakerScripts: [
      { file: 'deckmaker-entry.js', version: '2026-12-15-race-start-guide-001' },
      { file: 'deckmaker-deck.js', version: '2026-12-23-post-reset-003' },
      { file: 'deckmaker-lethal-post.js', version: '2026-12-23-damage-picker-002' },
      { file: 'deckmaker-filter.js', version: buildVersion },
      { file: 'deckmaker-ui.js', version: buildVersion },
      { file: 'deckmaker-shortage-ui.js', version: '2026-11-01-row-display-order-001' },
      { file: 'deckmaker-mulligan.js', version: '2026-12-15-mulligan-narrow-011' },
      { file: '../deck-post/deck-post-api.js', version: buildVersion },
      { file: 'deckmaker-post.js', version: '2026-12-23-post-reset-003' },
      { file: 'deckmaker-campaign.js', version: '2026-12-09-campaign-draft-id-001' },
      { file: 'deckmaker-tabs.js', version: '2026-12-15-restored-deck-guide-001' },
    ],
    navigationNetworkTimeoutMs: 4000,
    assetNetworkTimeoutMs: 4000,
    appShell: [
      './img/mosurogia_favicon.ico',
      './manifest.webmanifest',
      './cards.html',
      './deckmaker.html',
      './app-home.html',
      './img/パック/land-of-curiosities.jpg',
      './css/common.css?v=2026-12-31-l-pack-images-001',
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
      './img/profile/profile-emblem.svg',
      './img/icons/header_icon_6.webp',
      './img/icons/header_icon_7.webp',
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
