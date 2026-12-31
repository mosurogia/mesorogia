/**
 * js/pages/deckmaker/deckmaker-loader.js
 * - deckmakerページ専用ローダー：ページ専用JSを依存順で直列ロード
 * - HTML は共通JSの後に、このローダー1本だけを置けばよい
 *
 * ローダーで後から読み込まれたJSは DOMContentLoaded を取り逃がすことがあるため、
 * 読み込み完了後に 'deckmaker-page:ready' を dispatch し、各JSはそれを起点に初期化する。
 */
(function () {
  'use strict';

  const BASE = 'js/pages/deckmaker/';

  const configuredScripts = window.MESOROGIA_PWA_CACHE_CONFIG?.deckmakerScripts || [];
  const FILES = configuredScripts.length ? configuredScripts.map(item => item.file) : [
    'deckmaker-entry.js',
    'deckmaker-deck.js',
    'deckmaker-lethal-post.js',
    'deckmaker-filter.js',
    'deckmaker-ui.js',
    'deckmaker-shortage-ui.js',
    'deckmaker-mulligan.js',
    // 投稿画面と同じ通信処理を候補取得にも使う。
    '../deck-post/deck-post-api.js',
    'deckmaker-post.js',
    'deckmaker-campaign.js',
    'deckmaker-tabs.js',
  ];

  function getAssetVersion_() {
    return String(window.MESOROGIA_PWA_CACHE_CONFIG?.version || 'dev').trim() || 'dev';
  }

  function buildScriptUrl_(file, retry) {
    const params = new URLSearchParams();
    const draftFiles = ['deckmaker-post.js', 'deckmaker-campaign.js'];
    const selected = configuredScripts.find(item => item.file === file);
    const version = selected?.version || (['deckmaker-post.js', 'deckmaker-deck.js'].includes(file)
      ? '2026-12-23-post-reset-003'
      : draftFiles.includes(file)
      ? '2026-12-09-campaign-draft-id-001'
      : (file === 'deckmaker-shortage-ui.js' ? '2026-11-01-row-display-order-001'
        : ['deckmaker-deck.js', 'deckmaker-tabs.js'].includes(file) ? '2026-12-15-restored-deck-guide-001'
        : file === 'deckmaker-entry.js' ? '2026-12-15-race-start-guide-001'
        : file === 'deckmaker-lethal-post.js' ? '2026-12-23-damage-picker-002'
        : file === 'deckmaker-mulligan.js' ? '2026-12-15-mulligan-narrow-011' : getAssetVersion_()));
    params.set('v', version);
    if (retry) {
      params.set('retry', String(retry));
      params.set('t', String(Date.now()));
    }
    return `${BASE}${file}?${params.toString()}`;
  }

  // 依存順を守るため、1ファイルずつ読み込む。
  function loadSeq_(files, i, done) {
    if (!Array.isArray(files) || i >= files.length) {
      if (typeof done === 'function') done();
      return;
    }

    const file = String(files[i] || '').trim();
    if (!file) {
      loadSeq_(files, i + 1, done);
      return;
    }

    loadScript_(file, 0, () => loadSeq_(files, i + 1, done));
  }

  function loadScript_(file, retry, done) {
    const s = document.createElement('script');
    s.src = buildScriptUrl_(file, retry);
    s.async = false;

    window.debugLog?.('deckmaker JS読込前', file);

    s.onload = () => {
      window.debugLog?.('deckmaker JS読込成功', file);
      done();
    };

    s.onerror = () => {
      window.debugLog?.('deckmaker JS読込失敗', s.src);
      if (retry < 1) {
        loadScript_(file, retry + 1, done);
        return;
      }

      console.error('[deckmaker-page-loader] failed:', s.src);
      alert('ページの初期化に失敗しました（JSロード失敗）\n' + s.src);
    };

    document.head.appendChild(s);
  }

  const queue_ = [];

  window.onDeckmakerReady = window.onDeckmakerReady || function onDeckmakerReady(fn) {
    if (window.__deckmakerReadyFired) {
      try {
        fn && fn();
      } catch (e) {
        console.error(e);
      }
      return;
    }
    queue_.push(fn);
  };

  function fireReady_() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fireReady_, { once: true });
      return;
    }

    if (window.__deckmakerReadyFired) return;
    window.__deckmakerReadyFired = true;

    while (queue_.length) {
      const fn = queue_.shift();
      try {
        fn && fn();
      } catch (e) {
        console.error(e);
      }
    }

    window.dispatchEvent(new Event('deckmaker-page:ready'));
  }

  // 取得は並列に始め、実行と失敗時の再試行は引き続き依存順に行う。
  const preloads = document.createDocumentFragment();
  for (const file of FILES) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'script';
    link.href = buildScriptUrl_(file, 0);
    preloads.appendChild(link);
  }
  document.head.appendChild(preloads);
  window.fetchLatestCards?.().catch(() => {});
  loadSeq_(FILES, 0, fireReady_);
})();
