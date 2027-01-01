(() => {
    'use strict';

    const panel = document.querySelector('.app-home-matches');
    if (!panel) return;

    const byId = name => document.getElementById('app-home-match-' + name);
    const status = byId('status');
    const summary = byId('summary');
    const history = byId('history');
    const viewport = document.getElementById('app-home-scroll');    const next = byId('next');
    const nextLabel = byId('next-label');
    const retry = byId('retry');
    const api = window.AccountMatchResults;

    let generation = 0;
    let authState = 'checking';
    let near = !('IntersectionObserver' in window);
    let loaded = false;
    let recent = [];

    function getPlayedAt(match) {
        return String(match.playedAt || match.date || match.createdAt || '');
    }

    function dateOrder(match) {
        return Date.parse(getPlayedAt(match).replace(/^(\d{4})\/(\d{2})\/(\d{2}) /, '$1-$2-$3T')) || 0;
    }

    function renderHistory() {
        history.replaceChildren();
        summary.hidden = !recent.length;
        history.hidden = !recent.length;
        if (!recent.length) {
            summary.textContent = '';
            return;
        }
        const wins = recent.filter(match => match.result === 'win').length;
        const count = recent.length;
        summary.textContent = '直近' + count + '戦：' + wins + '勝' + (count - wins)
            + '敗 ｜ 勝率' + Math.round(wins * 100 / count) + '％';

        for (const match of recent.slice(0, 3)) {
            const item = document.createElement('li');
            const outcome = document.createElement('strong');
            outcome.className = match.result === 'win' ? 'app-home-matches__win' : 'app-home-matches__loss';
            outcome.textContent = match.result === 'win' ? '勝ち' : '負け';
            const opponent = document.createElement('span');
            opponent.textContent = String(match.opponentDeck || match.opponent || '対戦デッキ不明');
            const date = document.createElement('time');
            date.textContent = getPlayedAt(match).match(/^\d{4}[-/](\d{1,2})[-/](\d{1,2})/)?.slice(1).map(Number).join('/') || '';
            item.append(outcome, opponent, date);
            history.append(item);
        }
    }

    function mayApply(check, token) {
        return check === generation && authState === 'signed-in'
            && window.Auth?.token === token && api?.isReady();
    }

    async function loadHistory(check, token) {
        try {
            const res = await api.list({ limit: 10 });
            if (!mayApply(check, token)) return;
            if (!res?.ok) throw new Error();
            const list = [res.matches, res.results, res.items, res.list, res.data].find(Array.isArray) || [];
            recent = list.filter(match => ['win', 'lose'].includes(match?.result))
                .sort((a, b) => dateOrder(b) - dateOrder(a)).slice(0, 10);
            renderHistory();
            status.textContent = recent.length ? '' : '戦績はまだありません。下から記録できます。';
        } catch (_) {
            if (!mayApply(check, token)) return;
            status.textContent = '戦績を読み込めませんでした。';
            retry.hidden = false;
        }
    }

    function startLoad() {
        if (!near || loaded || authState !== 'signed-in') return;
        if (!api?.isReady()) {
            status.textContent = '戦績を読み込めませんでした。';
            return;
        }
        loaded = true;
        status.textContent = '戦績を読み込み中…';
        retry.hidden = true;
        const token = window.Auth.token;
        loadHistory(generation, token);
    }

    function setAuthState(state) {
        generation++;
        authState = state;
        loaded = false;
        recent = [];
        renderHistory();
        retry.hidden = true;
        nextLabel.textContent = ['signed-out', 'expired'].includes(state)
            ? 'ログイン ›' : '戦績ページ ›';
        panel.toggleAttribute('data-swipe-ready', state === 'signed-in' && isStandalone());
        status.textContent = {
            checking: 'ログイン確認中…',
            'signed-out': '戦績を表示するにはログインが必要です。',
            expired: 'ログインが切れています。',
            unknown: 'ログイン状態を確認できませんでした。',
            'signed-in': '戦績を読み込み中…',
        }[state];
        startLoad();
    }

    document.addEventListener('app-home:auth-state', event => setAuthState(event.detail));
    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            near = true;
            observer.disconnect();
            startLoad();
        }, { rootMargin: '180px 0px' });
        observer.observe(panel);
    }

    retry.addEventListener('click', () => {
        loaded = false;
        startLoad();
    });

    function isStandalone() {
        return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    }

    function canContinue(fromLink = false) {
        if (authState !== 'signed-in' || !isStandalone() || !panel.getClientRects().length) return false;
        const visible = viewport.getBoundingClientRect();
        const bounds = next.getBoundingClientRect();
        return (fromLink || viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 4)
            && bounds.top >= visible.top && bounds.bottom <= visible.bottom + 1;
    }

    const pull = byId('pull');
    const pullLabel = byId('pull-label');
    const pullDistance = 92;
    let gesture = null;
    let opening = false;

    function showPull(state, progress = 0) {
        const messages = {
            pulling: '上に引いて戦績を開く',
            ready: '指を離すと戦績を開く',
            opening: '戦績を開いています…',
        };
        pull.hidden = !state;
        pull.dataset.state = state;
        pull.style.setProperty('--pull-progress', String(Math.round(progress * 100)));
        const message = messages[state] || '';
        if (pullLabel.textContent !== message) pullLabel.textContent = message;
    }

    function continueToMatches() {
        if (opening) return;
        opening = true;
        if (isStandalone()) location.replace(next.href);
        else location.assign(next.href);
    }

    next.addEventListener('click', event => {
        if (!isStandalone() || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        continueToMatches();
    });

    function resetPull() {
        gesture = null;
        if (!opening) showPull('');
    }

    // 最下部または戦績リンク上から始めた上向きの操作だけを拾う。
    viewport.addEventListener('touchstart', event => {
        resetPull();
        const fromLink = next.contains(event.target);
        if (opening || event.touches.length !== 1 || !canContinue(fromLink)) return;
        const touch = event.touches[0];
        if (!panel.contains(event.target) && touch.clientY < viewport.getBoundingClientRect().height * .6) return;
        if (event.target.closest?.('.app-ad-mock')) return;
        gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, active: false, ready: false, fromLink };
    }, { passive: true });

    viewport.addEventListener('touchmove', event => {
        const start = gesture;
        if (!start) return;
        const touch = event.touches[0];
        if (event.touches.length !== 1 || touch.identifier !== start.id || !canContinue(start.fromLink)) {
            resetPull();
            return;
        }
        const vertical = start.y - touch.clientY;
        const horizontal = Math.abs(start.x - touch.clientX);
        if (!start.active) {
            if (horizontal > 12 && horizontal >= vertical) { resetPull(); return; }
            if (vertical > 3 && vertical > horizontal && event.cancelable) event.preventDefault();
            if (vertical < 10) return;
            start.active = true;
        }
        if (event.cancelable) event.preventDefault();
        start.ready = vertical >= pullDistance;
        showPull(start.ready ? 'ready' : 'pulling', Math.min(1, Math.max(0, vertical / pullDistance)));
    }, { passive: false });

    viewport.addEventListener('touchcancel', resetPull, { passive: true });
    viewport.addEventListener('touchend', event => {
        const start = gesture;
        const end = Array.from(event.changedTouches).find(touch => touch.identifier === start?.id);
        const shouldOpen = start?.ready && end && !event.touches.length
            && start.y - end.clientY >= pullDistance && canContinue(start.fromLink);
        if (!shouldOpen) { resetPull(); return; }
        gesture = null;
        showPull('opening');
        // スピナーの状態を描画してからページを切り替える。
        requestAnimationFrame(() => requestAnimationFrame(continueToMatches));
    }, { passive: true });

    window.addEventListener('pageshow', () => {
        opening = false;
        resetPull();
    });
})();
