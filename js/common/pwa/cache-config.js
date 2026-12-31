(function () {
  'use strict';

  // 同一ホストにあるテスト版から本番のキャッシュを削除しない。
  var isDemo = /^\/mesorogia(?:\/|$)/.test(self.location.pathname);
  var namespace = isDemo ? 'mosurogia-demo-' : 'mesorogia-';
  var buildVersion = '2026-12-31-tier-offline-001';
  var deckmakerScriptVersion = '2026-12-31-offline-cards-002';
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
      { file: 'deckmaker-filter.js', version: deckmakerScriptVersion },
      { file: 'deckmaker-ui.js', version: deckmakerScriptVersion },
      { file: 'deckmaker-shortage-ui.js', version: '2026-11-01-row-display-order-001' },
      { file: 'deckmaker-mulligan.js', version: '2026-12-15-mulligan-narrow-011' },
      { file: '../deck-post/deck-post-api.js', version: deckmakerScriptVersion },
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
      // Tier表の未接続案内とアプリ共通ナビを初回起動後も表示できるようにする。
      './manifest.webmanifest?v=2026-05-05-006',
      './css/common-page124.css?v=2026-12-31-l-pack-images-001',
      './css/common-page234.css?v=2026-05-05-006',
      './css/page6.css?v=2026-12-31-l-pack-images-001',
      './js/common/core/defs.js?v=2026-11-05-category-will-001',
      './js/common/core/event-features.js?v=2026-10-31-k-pack-001',
      './js/common/core/card-core.js?v=2026-12-16-dated-card-archives-001',
      './js/common/core/card-sort.js?v=2026-11-01-row-display-order-001',
      './js/common/core/app-helpers.js?v=2026-10-25-004',
      './js/common/storage/card-groups.js?v=2026-10-26-meta-optional-001',
      './js/common/card/card-detail.js?v=2026-12-16-card-detail-actions-002',
      './js/common/card/card-image-viewer.js?v=2026-05-05-008',
      './js/common/account/auth-core.js?v=2026-10-26-name-rules-001',
      './js/common/account/auth-ui.js?v=2026-10-27-post-profile-001',
      './js/common/account/account.js?v=2026-12-16-image-folders-001',
      './js/common/account/account-app-data-sync.js?v=2026-10-26-meta-optional-001',
      './js/common/pwa/cache-config.js?v=2026-12-31-offline-cards-002',
      './js/common/pwa/offline-cards.js?v=2026-12-31-offline-cards-002',
      './js/common/account/account-data-manager.js?v=2026-12-31-offline-cards-002',
      './js/common/ui/header-menu.js?v=2026-12-16-image-folders-001',
      './js/common/account/header-auth.js?v=2026-12-08-sidebar-account-001',
      './js/common/deck/tier-image-sources.js?v=2026-12-09-001',
      './js/pages/tier/tier-page.js?v=2026-12-31-tier-offline-001',
      './js/common/pwa/install-ui.js?v=2026-12-16-image-folders-001',
      './js/common/pwa/register.js?v=2026-12-31-offline-cards-002',
      './img/icons/header_icon_1.webp',
      './img/icons/header_icon_2.webp',
      './img/icons/header_icon_3.webp',
      './img/icons/header_icon_5.webp',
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
