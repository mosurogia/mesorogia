(function () {
  'use strict';

  // 同一ホストにあるテスト版から本番のキャッシュを削除しない。
  var isDemo = /^\/mesorogia(?:\/|$)/.test(self.location.pathname);
  var namespace = isDemo ? 'mosurogia-demo-' : 'mesorogia-';
  var buildVersion = '2027-01-01-app-dashboard-023';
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
    // 保存済みの旧HTMLより新しい起動シェルを優先するページ。
    currentShellPages: ['index.html', 'app-home.html', 'info.html', 'cards.html', 'deckmaker.html', 'tier.html', 'deck-post.html', 'match-results.html', 'history.html', 'glossary.html', 'profile-card.html'],
    appShell: [
      './img/mosurogia_favicon.ico',
      './manifest.webmanifest',
      './cards.html',
      './deckmaker.html',
      './app-home.html',
      './index.html',
      './history.html',
      './img/パック/land-of-curiosities.jpg',
      './css/common.css?v=2027-01-01-app-dashboard-023',
      './css/app-home-dashboard.css?v=2027-01-01-app-dashboard-023',
      './css/app-home-matches.css?v=2026-12-09-app-home-site-ui-001',
      './js/common/pwa/app-home-matches.js?v=2027-01-01-app-dashboard-023',
      './js/common/pwa/app-home.js?v=2026-12-09-app-pull-to-matches-001',
      './js/common/pwa/app-home-views.js?v=2027-01-01-app-dashboard-023',
      './js/common/account/account-match-results.js?v=2026-12-09-app-pull-to-matches-001',
      './deck-post.html',
      './match-results.html',
      './tier.html',
      // Tier表の未接続案内とアプリ共通ナビを初回起動後も表示できるようにする。
      './manifest.webmanifest?v=2027-01-01-app-dashboard-023',
      './css/common-page124.css?v=2026-12-31-l-pack-images-001',
      './css/common-page234.css?v=2026-05-05-006',
      './css/page6.css?v=2026-12-31-l-pack-images-001',
      './js/common/core/defs.js?v=2026-11-05-category-will-001',
      './js/common/core/event-features.js?v=2026-10-31-k-pack-001',
      './js/common/core/card-core.js?v=2026-12-16-dated-card-archives-001',
      './js/common/core/card-sort.js?v=2026-11-01-row-display-order-001',
      './js/common/core/app-helpers.js?v=2026-10-25-004',
      './js/common/storage/card-groups.js?v=2026-10-26-meta-optional-001',
      './js/common/card/card-detail.js?v=2027-01-01-cache-speed-001',
      './js/common/card/card-image-viewer.js?v=2026-05-05-008',
      './js/common/account/auth-core.js?v=2026-10-26-name-rules-001',
      './js/common/account/auth-ui.js?v=2026-10-27-post-profile-001',
      './js/common/account/account.js?v=2027-01-01-app-dashboard-023',
      './js/common/account/account-app-data-sync.js?v=2027-01-01-app-dashboard-023',
      './js/common/pwa/cache-config.js?v=2027-01-01-app-dashboard-023',
      './js/common/pwa/offline-cards.js?v=2027-01-01-cache-speed-001',
      './js/common/account/account-data-manager.js?v=2027-01-01-app-dashboard-023',
      './js/common/ui/header-menu.js?v=2026-12-16-image-folders-001',
      './js/common/account/header-auth.js?v=2026-12-08-sidebar-account-001',
      './js/common/deck/tier-image-sources.js?v=2026-12-09-001',
      './js/pages/tier/tier-page.js?v=2027-01-01-tier-speed-003',
      './js/common/pwa/install-ui.js?v=2027-01-01-app-dashboard-023',
      './js/common/pwa/register.js?v=2027-01-01-cache-speed-001',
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
      './public/packs.json',
      // 図鑑の動的ローダーが初回に必要とする版付きファイル（未訪問でも利用可能）。
      './js/pages/cards/cards-list.js?v=2027-01-01-cache-speed-001',
      './js/pages/cards/cards-view-mode.js?v=2027-01-01-cache-speed-001',
      './js/pages/cards/cards-groups-ui.js?v=2027-01-01-cache-speed-001',
      './js/pages/cards/cards-groups-drawer-sp.js?v=2027-01-01-cache-speed-001',
      './js/pages/cards/cards-checker-owned-ops.js?v=2027-01-01-cache-speed-001',
      './js/pages/cards/cards-checker-page.js?v=2027-01-01-cache-speed-001',
      './js/pages/cards/cards-checker-render.js?v=2027-01-01-cache-speed-001',
      // 起動シェルのスタイルとスクリプトを同じ版で確保する。
      './js/common/pwa/app-launch.js?v=2027-01-01-app-dashboard-023',
      './css/page0.css?v=2026-12-24-home-calendar-032',
      './js/pages/home/home.js?v=2027-01-01-app-dashboard-023',
      './js/common/account/auth-core.js?v=2026-12-09-app-home-auth-001',
      './css/page7.css?v=2027-01-01-app-dashboard-023',
      './js/pages/info/info-page.js?v=2027-01-01-app-dashboard-023',
      './css/page1.css?v=2026-12-08-group-actions-001',
      './css/page3.css?v=2026-12-31-l-pack-images-001',
      './js/common/core/card-sort.js?v=2026-11-19-group-management-013',
      './js/common/account/account-match-results.js?v=2026-05-05-006',
      './js/common/ui/floating-button.js?v=2026-06-14-001',
      './js/common/storage/owned.js?v=2026-05-05-006',
      './js/common/card/summary.js?v=2026-11-19-group-management-013',
      './js/common/ui/tabs.js?v=2026-05-05-006',
      './js/common/card/cardGrid.js?v=2026-11-19-group-management-013',
      './js/common/card/card-image-viewer.js?v=2026-05-05-006',
      './js/common/filter/keyword-filter.js?v=2026-12-09-search-perf-001',
      './js/common/filter/chip-bar.js?v=2026-05-05-006',
      './js/common/card/cardFilter.js?v=2026-12-29-l-pack-banner-001',
      './js/common/storage/card-groups.js?v=2026-11-19-management-001',
      './js/common/card/group-image-export.js?v=2026-10-25-006',
      './js/pages/cards/cards-page-loader.js?v=2027-01-01-cache-speed-001',
      './css/common-page234.css?v=2026-05-05-007',
      './css/common-page24.css?v=2026-05-05-007',
      './css/page2.css?v=2026-12-23-damage-help-001',
      './css/lethal-planner.css?v=2026-12-23-damage-picker-007',
      './js/common/storage/owned.js?v=2026-05-05-007',
      './js/common/account/account-match-results.js?v=2026-05-05-007',
      './js/common/ui/tabs.js?v=2026-05-05-007',
      './js/common/card/cardGrid.js?v=2026-11-01-row-display-order-001',
      './js/common/card/card-image-viewer.js?v=2026-05-05-007',
      './js/common/card/card-pick-modal.js?v=2026-12-16-image-folders-001',
      './js/common/filter/chip-bar.js?v=2026-05-05-007',
      './js/common/card/cardFilter.js?v=2026-12-09-search-perf-001',
      './js/common/storage/deck-saved-store.js?v=2026-12-09-saved-deck-rename-001',
      './js/common/ui/deck-saved-ui.js?v=2026-12-16-image-folders-001',
      './js/common/deck/deck-peek.js?v=2026-05-05-007',
      './js/common/deck/image-export.js?v=2026-05-05-007',
      './js/common/deck/deck-analysis.js?v=2026-05-05-007',
      './js/common/deck/deck-note-presets.js?v=2026-06-13-001',
      './js/common/deck/post-result-modal.js?v=2026-12-16-image-folders-001',
      './js/common/deck/screenshot-panel.js?v=2026-05-05-007',
      './js/common/deck/lethal-planner.js?v=2026-12-23-damage-help-001',
      './js/pages/deckmaker/deckmaker-loader.js?v=2026-12-31-offline-cards-002',
      // その他のアプリページでも最初の描画に必要なアセットを先に確保する。
      './css/common-page234.css?v=2026-05-05-008',
      './css/common-page24.css?v=2026-05-06-001',
      './css/page4.css?v=2026-12-31-l-pack-images-001',
      './css/lethal-planner.css?v=2026-12-16-lethal-report-confirm-001',
      './js/common/storage/owned.js?v=2026-05-05-008',
      './js/common/filter/chip-bar.js?v=2026-05-05-008',
      './js/common/account/account-match-results.js?v=2026-05-05-008',
      './js/common/deck/deck-peek.js?v=2026-12-08-post-tier-image-001',
      './js/common/deck/image-export.js?v=2026-05-05-008',
      './js/common/deck/deck-analysis.js?v=2026-05-05-008',
      './js/common/deck/deck-note-presets.js?v=2026-05-05-008',
      './js/common/deck/lethal-planner.js?v=2026-12-16-lethal-report-short-001',
      './js/pages/deck-post/deck-post-page-loader.js?v=2026-12-16-lethal-report-confirm-001',
      './css/common-page24.css?v=2026-05-05-006',
      './css/page5.css?v=2026-12-15-match-sticky-024',
      './js/common/storage/deck-saved-store.js?v=2026-05-05-006',
      './js/common/account/account-match-results.js?v=2026-07-12-008',
      './js/common/deck/image-export.js?v=2026-07-10-001',
      './js/pages/match-results/match-results.js?v=2026-12-16-image-folders-001',
      './css/history.css?v=2026-12-31-l-pack-images-001',
      './js/pages/history/history-page.js?v=2026-12-11-history-label-001',
      './css/page9.css?v=2026-12-07-error-ui-001',
      './js/pages/deck-post/deck-post-api.js?v=2026-10-27-profile-activity-default-002',
      './js/pages/profile-card/profile-card-activity.js?v=2026-11-06-activity-units-002',
      './js/pages/profile-card/profile-card-page.js?v=2026-12-07-error-ui-001',
      './css/page8.css?v=2026-09-15-045',
      './js/pages/glossary/glossary-page.js?v=2026-12-16-image-folders-001'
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

  if (typeof window !== 'undefined') {
    var smartKey = namespace + 'smart-save-v1';
    var smartEnabled = false;
    try { smartEnabled = localStorage.getItem(smartKey) === '1'; } catch (_) {}
    window.MesorogiaSmartSave = {
      enabled: function () { return smartEnabled; },
      setEnabled: function (value) {
        smartEnabled = !!value;
        try { localStorage.setItem(smartKey, smartEnabled ? '1' : '0'); } catch (_) {}
        window.dispatchEvent(new CustomEvent('mesorogia:smart-save-change', { detail: { enabled: smartEnabled } }));
        return smartEnabled;
      },
      clearTemporaryStorage: function () {
        var scope = new URL('.', location.href).pathname;
        try {
          var keys = [];
          for (var i = 0; i < localStorage.length; i++) {
            var key = localStorage.key(i);
            if (key === 'tier-list-cache-v2:' + scope || key === 'tier-sample-cache-v1:' + scope ||
                (key && (key.indexOf('DeckPostFirstPage:v1:' + scope + ':') === 0 ||
                    key.indexOf('DeckPostListAll:v2:' + scope + ':') === 0 ||
                    key.indexOf('DeckPostListPage:v3:' + scope + ':') === 0))) keys.push(key);
          }
          keys.forEach(function (key) { localStorage.removeItem(key); });
        } catch (_) {}
      }
    };
  }
}());
