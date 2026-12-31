/* =========================
 * pages/deckmaker/deckmaker-tabs.js
 * - デッキメーカーのタブ切替後処理
 * - ✅ どのタブでも共通同期（renderDeckList等）を必ず通す
 * ========================= */
(function () {
  'use strict';

  // デッキリストとマリガンは同じ枠を使う。表示だけを切り替え、手札は作り直さない。
  function setupDeckListTabs() {
    const group = document.querySelector('.deck-list-view-tabs');
    if (!group) return;
    const tabs = Array.from(group.querySelectorAll('[role="tab"]'));
    const actions = document.querySelector('#deck-layout .deck-list-actions');

    function activate(tab) {
      tabs.forEach((item) => {
        const active = item === tab;
        item.setAttribute('aria-selected', String(active));
        item.tabIndex = active ? 0 : -1;
        const panel = document.getElementById(item.getAttribute('aria-controls'));
        if (panel) panel.hidden = !active;
      });
      if (actions) actions.hidden = tab.id !== 'deck-list-view-tab';
      if (tab.id === 'deck-list-view-tab' && typeof window.autoscaleAllBadges === 'function') {
        requestAnimationFrame(window.autoscaleAllBadges);
      }
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activate(tab));
      tab.addEventListener('keydown', (event) => {
        const next =
          event.key === 'Home' ? 0 :
          event.key === 'End' ? tabs.length - 1 :
          event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length :
          event.key === 'ArrowRight' ? (index + 1) % tabs.length : -1;
        if (next < 0) return;
        event.preventDefault();
        activate(tabs[next]);
        tabs[next].focus();
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupDeckListTabs, { once: true });
  } else {
    setupDeckListTabs();
  }

  const MULLIGAN_ANALYSIS_GUIDE_KEY = 'deckmaker_mulligan_analysis_guide_seen_at';
  const MULLIGAN_ANALYSIS_GUIDE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
  const MULLIGAN_ANALYSIS_GUIDE_HIDE_MS = 10000;
  const MULLIGAN_ANALYSIS_GUIDE_DISABLE_RECENT_CHECK = false;
  const MULLIGAN_ANALYSIS_GUIDE_RESET_ON_RELOAD = true;
  let mulliganAnalysisGuideTimer = 0;

  if (MULLIGAN_ANALYSIS_GUIDE_RESET_ON_RELOAD) {
    try { localStorage.removeItem(MULLIGAN_ANALYSIS_GUIDE_KEY); } catch (_) {}
  }

  function getDeckCardCount() {
    return Object.values(window.deck || {}).reduce((sum, count) => sum + (count | 0), 0);
  }

  const RACE_GUIDE_KEY = 'deckmaker_race_guide_seen_at';
  const RACE_GUIDE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
  let raceGuideTimer = 0;

  function hideRaceGuide() {
    const guide = document.getElementById('dm-race-guide');
    if (guide) guide.hidden = true;
    clearTimeout(raceGuideTimer);
    raceGuideTimer = 0;
  }

  // 起動処理と下書き確認の後、空のデッキを開いたときだけ案内する。
  document.addEventListener('deckmaker:initial-view-ready', () => {
    const guide = document.getElementById('dm-race-guide');
    const button = document.getElementById('toggle-invalid-race');
    if (!guide || !button || getDeckCardCount() !== 0 ||
        !document.getElementById('build')?.classList.contains('active') ||
        button.classList.contains('active') ||
        document.querySelector('#dmRestoreModal, dialog[open]')) return;

    try {
      const now = Date.now();
      const last = Number(localStorage.getItem(RACE_GUIDE_KEY) || 0);
      if (last > 0 && now - last < RACE_GUIDE_INTERVAL_MS) return;
      localStorage.setItem(RACE_GUIDE_KEY, String(now));
    } catch (_) {
      return; // 履歴を保存できないときは毎回表示しない。
    }

    guide.hidden = false;
    raceGuideTimer = window.setTimeout(hideRaceGuide, 10000);
    button.addEventListener('click', hideRaceGuide, { once: true });
  }, { once: true });

  let restoredDeckGuideHasPriority = false;
  let restoredDeckGuideTimer = 0;

  function hideRestoredDeckGuide() {
    const guide = document.getElementById('dm-restored-deck-guide');
    if (guide) guide.hidden = true;
    clearTimeout(restoredDeckGuideTimer);
    restoredDeckGuideTimer = 0;
  }

  document.addEventListener('deckmaker:draft-restored', () => {
    const guide = document.getElementById('dm-restored-deck-guide');
    if (!guide || getDeckCardCount() < 30 ||
        !document.getElementById('build')?.classList.contains('active')) return;

    // 復元直後は分析・投稿だけを案内し、同じデッキにマリガン案内を続けて出さない。
    restoredDeckGuideHasPriority = true;
    updateMulliganAnalysisGuide_();
    hideRestoredDeckGuide();
    guide.hidden = false;
    restoredDeckGuideTimer = window.setTimeout(hideRestoredDeckGuide, 10000);
  });

  function hasRecentlyShownMulliganAnalysisGuide_() {
    if (MULLIGAN_ANALYSIS_GUIDE_DISABLE_RECENT_CHECK) return false;
    try {
      const last = Number(localStorage.getItem(MULLIGAN_ANALYSIS_GUIDE_KEY) || 0);
      return last > 0 && Date.now() - last < MULLIGAN_ANALYSIS_GUIDE_INTERVAL_MS;
    } catch (_) {
      return true;
    }
  }

  function updateMulliganAnalysisGuide_() {
    const isBuildVisible = document.getElementById('build')?.classList.contains('active');
    const deckCount = getDeckCardCount();
    if (raceGuideTimer && (deckCount > 0 || !isBuildVisible)) hideRaceGuide();
    if (deckCount < 30) restoredDeckGuideHasPriority = false;
    if (restoredDeckGuideTimer && (deckCount < 30 || !isBuildVisible)) hideRestoredDeckGuide();

    const guide = document.getElementById('mulligan-analysis-guide');
    if (!guide) return;

    const shouldShow = isBuildVisible
      && deckCount >= 30
      && !restoredDeckGuideHasPriority
      && !document.getElementById('dmRestoreModal')
      && !hasRecentlyShownMulliganAnalysisGuide_();

    if (mulliganAnalysisGuideTimer) {
      clearTimeout(mulliganAnalysisGuideTimer);
      mulliganAnalysisGuideTimer = 0;
    }
    guide.hidden = !shouldShow;
    if (!shouldShow) return;

    try { localStorage.setItem(MULLIGAN_ANALYSIS_GUIDE_KEY, String(Date.now())); } catch (_) {}
    mulliganAnalysisGuideTimer = window.setTimeout(() => {
      guide.hidden = true;
      mulliganAnalysisGuideTimer = 0;
    }, MULLIGAN_ANALYSIS_GUIDE_HIDE_MS);
  }

  // タブ切替後の共通処理（タブ固有処理は tab:switched 内で分岐）
  window.afterTabSwitched ??= function (targetId) {};

  document.addEventListener('tab:switched', (e) => {
    const id = e?.detail?.targetId;

    // ----------------------------
    // 1) タブ固有処理（returnしない）
    // ----------------------------
    if (id === 'edit') {
      // 分析タブのグラフ更新（分析タブ内のサブタブ切替はこれに含まない）
      if (typeof window.updateDeckAnalysis === 'function') window.updateDeckAnalysis();
      if (typeof window.updateExchangeSummary === 'function') window.updateExchangeSummary();

      window.scrollTo({ top: 0, behavior: 'smooth' });
      requestAnimationFrame(updateMulliganAnalysisGuide_);
    }

    if (id === 'build') {
      // 所持オーバーレイ同期
      if (typeof window.refreshOwnedOverlay === 'function') window.refreshOwnedOverlay();

      // hideInvalidRace ONの時だけ hidden-by-grayscale を反映
      if (window.DeckmakerFilter?.applyHideInvalidRaceView) {
        window.DeckmakerFilter.applyHideInvalidRaceView();
      }
      // ✅ 旧互換：デッキ種族に応じたモノクロ/使用中ラベルを再適用
    if (typeof window.updateCardDisabling === 'function') window.updateCardDisabling();
    if (typeof window.applyGrayscaleFilter === 'function') window.applyGrayscaleFilter();
      requestAnimationFrame(updateMulliganAnalysisGuide_);
    }

    if (id === 'info-tab') {
      if (typeof window.updateDeckSummaryDisplay === 'function') window.updateDeckSummaryDisplay();
      if (typeof window.updateExchangeSummary === 'function') window.updateExchangeSummary();
      requestAnimationFrame(updateMulliganAnalysisGuide_);
    }

    if (id === 'info-tab' || id === 'post-tab') {
      if (typeof window.syncDeckNameFields === 'function') window.syncDeckNameFields();
    }
    if (id === 'post-tab') {
      // 投稿タブ初期化（旧 afterTabSwitched 相当）
      if (typeof window.initDeckPostTab === 'function') window.initDeckPostTab();
    }

    // ----------------------------
    // 2) ✅ 共通同期（どのタブでも必ずやる）
    // ----------------------------
    // デッキリストの×Nバッジ同期
    if (typeof window.renderDeckList === 'function' && document.getElementById('deck-card-list')) {
      window.renderDeckList();
      if (typeof window.autoscaleAllBadges === 'function') {
        requestAnimationFrame(window.autoscaleAllBadges);
      }
    }

    // 既存互換：他コードがこのイベントでプレビューを閉じる等
    document.dispatchEvent(new Event('deckTabSwitched'));
  });
    // =====================================================
  // 互換API：分析＆投稿タブ → デッキ投稿まで一気に移動
  // - HTML: onclick="goToAnalyzeTab()" の互換 :contentReference[oaicite:8]{index=8}
  // =====================================================
  function goToAnalyzeSubtab(subtabId, subtabClass) {
    // 1) 上段タブを edit に
    const tab2 = document.querySelector('#tab2');
    if (tab2 && typeof window.switchTab === 'function') {
      window.switchTab('edit', tab2);
    }

    // 2) edit内サブタブを切り替え
    const subtabBtn =
      document.querySelector(`#deck-info .${subtabClass}`) ||
      document.querySelector(`#deck-info [onclick*="${subtabId}"]`);

    if (subtabBtn && typeof window.switchTab === 'function') {
      window.switchTab(subtabId, subtabBtn);
    }

    // 3) 念のため同期（tab:switched側でも共通同期されるが、旧page2互換で保険）
    requestAnimationFrame(() => {
      if (typeof window.renderDeckList === 'function') window.renderDeckList();
      if (typeof window.updateDeckAnalysis === 'function') window.updateDeckAnalysis();
      if (typeof window.updateExchangeSummary === 'function') window.updateExchangeSummary();
    });
  }

  // アプリの戻るボタンも、既存のタブ切替とデッキ同期を通す。
  window.goToDeckBuildTab ??= function goToDeckBuildTab() {
    const tab = document.getElementById('tab1');
    const build = document.getElementById('build');
    if (!tab || !build || typeof window.switchTab !== 'function') return;
    window.switchTab('build', tab);
    build.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  window.goToDeckInfoTab ??= function goToDeckInfoTab() {
    goToAnalyzeSubtab('info-tab', 'info-tab-bar');
  };

  window.goToAnalyzeTab ??= function goToAnalyzeTab() {
    goToAnalyzeSubtab('post-tab', 'post-tab-bar');
  };

  // 構築から既存のマリガンタブを直接開く。
  window.goToDeckMulliganTab = function goToDeckMulliganTab() {
    const tab = document.getElementById('deck-mulligan-view-tab');
    if (!tab) return;
    goToAnalyzeSubtab('info-tab', 'info-tab-bar');
    tab.click();
    tab.focus({ preventScroll: true });
  };

  window.updateMulliganAnalysisGuide = updateMulliganAnalysisGuide_;
})();
