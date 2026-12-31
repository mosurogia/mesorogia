/* =========================
 * 旧ショートカットから、新しいアプリホームへ案内する。
 * ========================= */
(function () {
  'use strict';

  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches ||
    navigator.standalone === true;
  if (!standalone) return;

  const script = document.currentScript;
  if (!script?.src) return;
  const scope = new URL('../../../', script.src);
  const current = new URL(location.href);
  if (current.origin !== scope.origin || !current.pathname.startsWith(scope.pathname)) return;

  document.documentElement.classList.add('mesorogia-app-mode');
  const page = current.pathname.slice(scope.pathname.length);
  const home = new URL('app-home.html', scope);
  // 同じホスト上のデモ版・本番版を分離する。永続データは変更しない。
  const key = 'mesorogiaPwaLaunch:session:' + scope.pathname;
  let started = false;
  try { started = sessionStorage.getItem(key) === '1'; } catch (_) {}
  function markStarted() {
    try { sessionStorage.setItem(key, '1'); } catch (_) {}
  }

  const legacyPages = new Set([
    '', 'index.html', 'cards.html', 'deckmaker.html', 'deck-post.html',
    'tier.html', 'info.html', 'match-results.html', 'profile-card.html',
    'glossary.html', 'history.html'
  ]);
  // 共有リンクやフィルター付きURL、戻る・進む、アプリ内の画面遷移は保つ。
  let internalReferrer = false;
  try {
    const referrer = new URL(document.referrer);
    internalReferrer = referrer.origin === scope.origin &&
      referrer.pathname.startsWith(scope.pathname) && referrer.pathname !== current.pathname;
  } catch (_) {}
  const navigation = performance.getEntriesByType?.('navigation')?.[0];
  if (!legacyPages.has(page) || current.search || current.hash || started ||
      internalReferrer || navigation?.type === 'back_forward') {
    markStarted();
    return;
  }

  // 旧版の起動先に残っていた端末も、現在のセッションの初回に案内する。
  // ホーム自身でセッションを記録するので、再読込時のループを防ぐ。
  location.replace(home.href);
}());
