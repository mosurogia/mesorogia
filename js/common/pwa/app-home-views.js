/* アプリホーム内の表示切替。履歴・下部ナビのホームからも戻れる。 */
(() => {
    'use strict';
    const root = document.querySelector('.app-home-content');
    const viewport = document.getElementById('app-home-scroll');
    if (!root || !viewport) return;
    function renderView(focus = false) {
        const requested = location.hash.slice(1);
        const view = ['calendar', 'tools'].includes(requested) ? requested : 'home';
        root.dataset.appHomeActiveView = view;
        for (const panel of root.querySelectorAll(':scope > [data-app-home-view]')) {
            panel.hidden = panel.dataset.appHomeView !== view;
        }
        viewport.scrollTop = 0;
        window.dispatchEvent(new CustomEvent('app-home:view-change', { detail: view }));
        if (focus && view !== 'home') root.querySelector('[data-app-home-view="' + view + '"] h1')?.focus({ preventScroll: true });
    }
    window.addEventListener('hashchange', () => renderView(true));
    window.addEventListener('pageshow', () => renderView(false));
    renderView(false);
})();
