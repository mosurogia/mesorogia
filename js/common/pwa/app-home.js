(() => {
    'use strict';

    const status = document.getElementById('app-launcher-auth');
    const auth = window.Auth;
    if (!status) return;

    let currentCheck = 0;
    function display(state, label) {
        status.dataset.state = state;
        status.textContent = label;
        document.dispatchEvent(new CustomEvent('app-home:auth-state', { detail: state }));
    }

    async function checkLogin() {
        const check = ++currentCheck;
        if (!auth?.init) {
            display('unknown', 'ログイン状態を確認できません');
            return;
        }
        display('checking', 'ログイン確認中…');
        const noticeTimer = setTimeout(() => {
            if (check === currentCheck) display('unknown', 'ログイン状態を確認できません');
        }, 5000);
        try {
            // 保存済みの表示名だけで判断せず、ログイン情報をサーバーで確認する。
            const pending = auth.init();
            const hadSession = Boolean(auth.token);
            const result = await pending;
            if (check !== currentCheck) return;
            if (!hadSession) display('signed-out', '未ログイン');
            else if (result?.offline) display('unknown', 'ログイン状態を確認できません');
            else if (result?.ok && auth.user) display('signed-in', 'ログイン中');
            else display('expired', 'ログインが切れています');
        } catch (_) {
            if (check === currentCheck) display('unknown', 'ログイン状態を確認できません');
        } finally {
            clearTimeout(noticeTimer);
        }
    }

    checkLogin();
    window.addEventListener('storage', (event) => {
        if (event.key === 'mos_auth_token_v1' || event.key === null) checkLogin();
    });
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) checkLogin();
    });
})();
