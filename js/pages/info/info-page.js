/* =========================
 * 情報ページ
 * ========================= */
(function () {
  'use strict';

  function openSettings_() {
    if (typeof window.openAccountDataModal === 'function') {
      window.openAccountDataModal({ scope: 'all' });
      return;
    }

    if (typeof window.openAccountModal === 'function') {
      window.openAccountModal();
    }
  }

  function init_() {
    document.querySelector('[data-info-open-settings]')?.addEventListener('click', openSettings_);
    const section = new URLSearchParams(location.search).get('section');
    // アプリ版は設定とお知らせを最上段にまとめる。Web版の順序は維持する。
    requestAnimationFrame(() => {
      const grid = document.querySelector('.info-page-grid');
      // 広告配信は行わず、ローカル試作のみ仮広告を表示する。
      const ad = grid?.querySelector('.app-ad-mock--info');
      const local = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(location.hostname);
      if (ad) ad.hidden = !(local && document.body.classList.contains('is-pwa-standalone') && new URLSearchParams(location.search).get('ad-preview') !== '0');
      const title = grid?.querySelector('.info-app-header');
      const news = grid?.querySelector('.info-news-card');
      const settings = grid?.querySelector('[aria-labelledby="info-settings-title"]');
      if (document.body.classList.contains('is-pwa-standalone') && title && news && settings) {
        (ad || title).after(settings, news);
        settings.querySelector('h2').textContent = 'アカウント・アプリ設定';
      }
      if (section === 'calendar') {
        // 旧リンクからもアプリ専用カレンダーへ移動できるようにする。
        if (document.body.classList.contains('is-pwa-standalone')) {
          location.replace('app-home.html#calendar');
          return;
        }
        grid?.querySelector('.info-calendar-card')?.scrollIntoView({ block: 'start' });
      }
    });
    // アプリホームからのショートカットは目的の機能を開いた状態にする。
    if (section === 'calendar') {
      const calendar = document.querySelector('.info-calendar-card');
      if (calendar) calendar.open = true;
    } else if (section === 'settings') {
      openSettings_();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init_, { once: true });
  } else {
    init_();
  }
}());
