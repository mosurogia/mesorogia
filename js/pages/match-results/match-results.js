/* =========================
 * js/pages/match-results/match-results.js
 * - 戦績ページの保存デッキ一覧・戦績表示・登録フォーム・履歴編集
 * ========================= */
(function () {
  'use strict';

  let activeDeckIndex_ = -1;
  let activeScope_ = 'overall';
  let activeOpponentRace_ = '';
  let loadMatchesRequestId_ = 0;
  let cachedMatches_ = [];
  let matchesLoaded_ = false;
  let matchesDirty_ = false;
  let matchesLoading_ = false;
  let matchesLoadFailed_ = false;
  let editingMatchId_ = '';
  let summaryChartExpanded_ = false;
  let summaryOpponentsOpen_ = false;
  let summaryRecentOnly_ = false;
  let summaryOpponentHistoryFilter_ = '';
  let lastSummaryPlaceholderKey_ = '';
  let summaryDeckSelectLastFocus_ = null;
  let loginRequiredPromptShown_ = false;
  let loginRequiredPromptTimer_ = 0;
  let loginRequiredPromptAttempts_ = 0;
  let matchEntryToastTimer_ = 0;
  let summaryDateFilterFrom_ = '';
  let summaryDateFilterTo_ = '';
  let summaryEnvironmentFilterId_ = '';
  let summaryTournamentFilterName_ = '';
  let summaryEnvironmentCatalog_ = [];
  let summaryEnvironmentCatalogPromise_ = null;
  const MATCH_IMAGE_OPPONENT_SELECTION_MAX_ = 5;
  const MATCH_SUMMARY_RECENT_LIMIT_ = 100;
  const CUSTOM_OPPONENT_KEY_ = 'matchResultsCustomOpponentDecks';
  const ENVIRONMENTS_JSON_URL_ = './public/environments.json';
  const TIER_API_URL_ = 'https://script.google.com/macros/s/AKfycbww_gGboqJK5g5Fw3wLXSQO0uGw9Zx8pRG9F9falVfb_aVkwb_KcVmr6sK2RpjOw8mS3Q/exec';
  const TIER_CACHE_KEY_ = 'tier-list-cache-v1';
  const RECENT_MATCH_LIMIT_ = 10;
  const TOURNAMENT_NAME_MAX_COUNT_ = 8;
  const TOURNAMENT_NAME_HISTORY_KEY_ = 'matchResultsTournamentNames';
  const TOURNAMENT_NAME_HISTORY_MAX_ = 24;
  const TOURNAMENT_GAME_LABELS_ = ['1試合目', '2試合目', '3試合目'];

  function escapeHtml_(value) {
    if (typeof window.escapeHtml_ === 'function') return window.escapeHtml_(value);
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function showMatchEntryToast_(message) {
    let toast = document.getElementById('matchEntryToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'matchEntryToast';
      toast.className = 'match-entry-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }

    toast.textContent = String(message || '');
    toast.classList.add('is-visible');
    clearTimeout(matchEntryToastTimer_);
    matchEntryToastTimer_ = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 2600);
  }

  function isLoggedIn_() {
    const auth = window.Auth || {};
    return !!(auth.user && auth.token && auth.verified);
  }

  function openLoginRequiredModal_() {
    if (loginRequiredPromptShown_ || isLoggedIn_()) return;

    const modal = document.getElementById('authLoginModal');
    if (!modal) return;

    loginRequiredPromptShown_ = true;
    if (typeof window.openAuthModal === 'function') {
      window.openAuthModal('login');
    } else {
      modal.style.display = 'flex';
    }

    const title = document.getElementById('authLoginModalTitle');
    if (title) title.textContent = 'ログインをしてください';

    const status = document.getElementById('auth-inline-status');
    if (status) status.textContent = '戦績ページを利用するにはログインが必要です。';

    modal.style.zIndex = '10000';
    const content = modal.querySelector('.modal-content');
    if (content) content.style.zIndex = '10001';

    try {
      document.getElementById('auth-username')?.focus?.();
    } catch (_) {}
  }

  function scheduleLoginRequiredPrompt_() {
    if (loginRequiredPromptShown_ || isLoggedIn_()) return;
    if (loginRequiredPromptTimer_) clearTimeout(loginRequiredPromptTimer_);

    const auth = window.Auth || {};
    const waitingForTokenCheck = !!auth.token && !auth.verified;
    if (waitingForTokenCheck && loginRequiredPromptAttempts_ < 20) {
      loginRequiredPromptAttempts_ += 1;
      loginRequiredPromptTimer_ = setTimeout(scheduleLoginRequiredPrompt_, 300);
      return;
    }

    loginRequiredPromptTimer_ = setTimeout(openLoginRequiredModal_, 0);
  }

  function pad2_(n) {
    return String(n).padStart(2, '0');
  }

  function formatNow_() {
    const d = new Date();
    return `${d.getFullYear()}/${pad2_(d.getMonth() + 1)}/${pad2_(d.getDate())} ${pad2_(d.getHours())}:${pad2_(d.getMinutes())}:${pad2_(d.getSeconds())}`;
  }

  function parseMatchDateValue_(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';

    const direct = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T]\d{1,2}:\d{1,2}(?::\d{1,2})?)?$/.exec(value);
    if (direct) {
      return `${direct[1]}-${pad2_(direct[2])}-${pad2_(direct[3])}`;
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${pad2_(date.getMonth() + 1)}-${pad2_(date.getDate())}`;
  }

  function getMatchDateValue_(match) {
    return [match?.playedAt, match?.date, match?.createdAt].map(parseMatchDateValue_).find(Boolean) || '';
  }

  function ymdToTime_(value) {
    const ymd = parseMatchDateValue_(value);
    if (!ymd) return 0;
    const time = Date.parse(`${ymd}T00:00:00`);
    return Number.isNaN(time) ? 0 : time;
  }

  function normalizeSummaryEnvironment_(row) {
    const envId = String(row?.env_id || row?.envId || row?.id || '').trim();
    const label = String(row?.label || row?.name || envId || '').trim();
    const startAt = parseMatchDateValue_(row?.start_at || row?.startAt);
    const endAt = parseMatchDateValue_(row?.end_at || row?.endAt);
    if (!envId || !label || !startAt) return null;

    return {
      envId,
      label,
      startAt,
      endAt,
      note: String(row?.note || '').trim(),
    };
  }

  function completeSummaryEnvironmentRanges_(rows) {
    const list = (rows || [])
      .map(normalizeSummaryEnvironment_)
      .filter(Boolean)
      .sort((a, b) => ymdToTime_(a.startAt) - ymdToTime_(b.startAt));

    return list.map((env, index) => {
      if (env.endAt) return env;

      const next = list[index + 1];
      const nextStart = ymdToTime_(next?.startAt);
      if (!nextStart) return env;

      const end = new Date(nextStart - 24 * 60 * 60 * 1000);
      return {
        ...env,
        endAt: `${end.getFullYear()}-${pad2_(end.getMonth() + 1)}-${pad2_(end.getDate())}`,
      };
    });
  }

  function loadSummaryEnvironmentCatalog_() {
    if (summaryEnvironmentCatalogPromise_) return summaryEnvironmentCatalogPromise_;

    summaryEnvironmentCatalogPromise_ = fetch(ENVIRONMENTS_JSON_URL_, { cache: 'no-store' })
      .then(res => {
        if (!res.ok) throw new Error(`environment json ${res.status}`);
        return res.json();
      })
      .then(json => {
        const raw = Array.isArray(json) ? json : (json?.environments || []);
        summaryEnvironmentCatalog_ = completeSummaryEnvironmentRanges_(raw);
        return summaryEnvironmentCatalog_;
      })
      .catch(err => {
        console.warn('[match-results] environments.json 読み込み失敗:', err);
        summaryEnvironmentCatalog_ = [];
        return [];
      });

    return summaryEnvironmentCatalogPromise_;
  }

  function getSummaryEnvironmentById_(envId) {
    const id = String(envId || '').trim();
    return summaryEnvironmentCatalog_.find(env => env.envId === id) || null;
  }

  function isMatchInSummaryEnvironment_(match, env) {
    const matchTime = ymdToTime_(getMatchDateValue_(match));
    const startTime = ymdToTime_(env?.startAt);
    if (!matchTime || !startTime) return false;

    const endTime = ymdToTime_(env?.endAt);
    if (matchTime < startTime) return false;
    return !endTime || matchTime <= endTime;
  }

  function isMatchInSummaryDateRange_(match) {
    const environment = getSummaryEnvironmentById_(summaryEnvironmentFilterId_);
    if (environment) return isMatchInSummaryEnvironment_(match, environment);

    const dateValue = getMatchDateValue_(match);
    if (!dateValue) return !summaryDateFilterFrom_ && !summaryDateFilterTo_;
    if (summaryDateFilterFrom_ && dateValue < summaryDateFilterFrom_) return false;
    if (summaryDateFilterTo_ && dateValue > summaryDateFilterTo_) return false;
    return true;
  }

  function getMatchTournamentNames_(match) {
    return (getFullTournament_(match)?.names || [])
      .map(name => String(name || '').trim())
      .filter(Boolean);
  }

  function isMatchInSummaryTournament_(match) {
    const selected = String(summaryTournamentFilterName_ || '').trim();
    if (!selected) return true;
    const selectedKey = normalizeTournamentText_(selected);
    return getMatchTournamentNames_(match)
      .some(name => normalizeTournamentText_(name) === selectedKey);
  }

  function getSummaryTournamentOptions_() {
    const map = new Map();
    getVisibleMatchesBeforeDateFilter_().forEach(match => {
      getMatchTournamentNames_(match).forEach(name => {
        const key = normalizeTournamentText_(name);
        if (!key || map.has(key)) return;
        map.set(key, name);
      });
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'ja'));
  }

  function getSummaryTournamentFilterLabel_() {
    return summaryTournamentFilterName_ || '指定なし';
  }

  function isSummaryTournamentFilterActive_() {
    return !!String(summaryTournamentFilterName_ || '').trim();
  }

  function getTournamentRoundOrder_(round) {
    const key = normalizeTournamentText_(round);
    const order = {
      r1: 1,
      r2: 2,
      r3: 3,
      r4: 4,
      r5: 5,
      top16: 16,
      top8: 18,
      '準々決勝': 20,
      '準決勝': 30,
      '決勝': 40,
      'その他': 90,
    };
    return order[key] || 99;
  }

  function getTournamentMatchRows_(matches) {
    return (Array.isArray(matches) ? matches : [])
      .map((match, index) => {
        const tournament = getFullTournament_(match);
        if (!tournament) return null;
        const round = tournament.rounds[0] || '';
        const wins = tournament.games.filter(game => String(game?.result || '').toLowerCase() === 'win').length;
        const losses = tournament.games.filter(game => String(game?.result || '').toLowerCase() === 'lose').length;
        return {
          index,
          round,
          result: String(match?.result || '').toLowerCase() === 'win' ? '○' : '×',
          opponentDeck: String(match?.opponentDeck || match?.opponent || '').trim(),
          playerName: String(tournament.opponent || '').trim(),
          score: `${wins}-${losses}`,
          order: getTournamentRoundOrder_(round),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.order - b.order || a.index - b.index);
  }

  function getTournamentPlacementCandidate_(round, isWin) {
    const key = normalizeTournamentText_(round)
      .replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
      .replace(/\s+/g, '');
    if (!key) return null;

    if (key === 'top16' || key === 'best16' || key === 'ベスト16') {
      return isWin ? { rank: 8, label: 'ベスト8' } : { rank: 16, label: 'ベスト16' };
    }
    if (key === 'top8' || key === 'best8' || key === 'ベスト8' || key === '準々決勝') {
      return isWin ? { rank: 4, label: 'ベスト4' } : { rank: 8, label: 'ベスト8' };
    }
    if (key === 'top4' || key === 'best4' || key === 'ベスト4' || key === '準決勝') {
      return isWin ? { rank: 2, label: '決勝' } : { rank: 4, label: 'ベスト4' };
    }
    if (key === '決勝') {
      return isWin ? { rank: 1, label: '優勝' } : { rank: 2, label: '決勝' };
    }
    return null;
  }

  function getTournamentPlacementLabel_(matches) {
    return getTournamentMatchRows_(matches)
      .map(row => getTournamentPlacementCandidate_(row.round, row.result === '○'))
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank)[0]?.label || '';
  }

  function formatDateFilterLabel_(value) {
    if (!value) return '';
    const parts = String(value).split('-');
    if (parts.length !== 3) return value;
    return `${Number(parts[0])}/${Number(parts[1])}/${Number(parts[2])}`;
  }

  function getSummaryDateFilterLabel_() {
    const environment = getSummaryEnvironmentById_(summaryEnvironmentFilterId_);
    if (environment) return environment.label;

    if (!summaryDateFilterFrom_ && !summaryDateFilterTo_) return '全期間';
    const from = summaryDateFilterFrom_ ? formatDateFilterLabel_(summaryDateFilterFrom_) : '指定なし';
    const to = summaryDateFilterTo_ ? formatDateFilterLabel_(summaryDateFilterTo_) : '指定なし';
    return `${from} - ${to}`;
  }

  function getTodayDateValue_() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2_(d.getMonth() + 1)}-${pad2_(d.getDate())}`;
  }

  function renderSummaryEnvironmentSelectHtml_(selectedId) {
    const selectedEnvironment = getSummaryEnvironmentById_(selectedId);
    const options = summaryEnvironmentCatalog_
      .slice()
      .sort((a, b) => ymdToTime_(b.startAt) - ymdToTime_(a.startAt))
      .map(env => {
        const selected = env.envId === selectedId ? ' selected' : '';
        return `<option value="${escapeHtml_(env.envId)}"${selected}>${escapeHtml_(env.label)}</option>`;
      })
      .join('');
    const disabledAttr = summaryEnvironmentCatalog_.length ? '' : ' disabled';
    const rangeText = selectedEnvironment
      ? `${formatDateFilterLabel_(selectedEnvironment.startAt)} - ${selectedEnvironment.endAt ? formatDateFilterLabel_(selectedEnvironment.endAt) : '指定なし'}`
      : '';
    const metaHtml = selectedEnvironment
      ? `
        <div class="match-summary-environment-meta">
          <span>期間：${escapeHtml_(rangeText)}</span>
          ${selectedEnvironment.note ? `<span>${escapeHtml_(selectedEnvironment.note)}</span>` : ''}
        </div>
      `
      : '';

    return `
      <label class="match-summary-environment-field">
        <span>環境から選ぶ</span>
        <select class="match-summary-environment-select" data-match-summary-environment-select${disabledAttr}>
          <option value="">環境を選択</option>
          ${options}
        </select>
      </label>
      ${metaHtml}
    `;
  }

  function renderSummaryTournamentListHtml_(matches) {
    const rows = getTournamentMatchRows_(matches);
    if (!rows.length) {
      return '<div class="match-summary-tournament-list-empty">大会戦績がありません</div>';
    }

    return `
      <div class="match-summary-tournament-list">
        ${rows.map(row => `
          <div class="match-summary-tournament-row">
            <div class="match-summary-tournament-main">
              <span class="match-summary-tournament-round">${escapeHtml_(row.round || '-')}</span>
              <span class="match-summary-tournament-result ${row.result === '○' ? 'is-win' : 'is-lose'}">${escapeHtml_(row.result)}</span>
              <span class="match-summary-tournament-vs">対 ${escapeHtml_(row.opponentDeck || '未入力')}</span>
            </div>
            <div class="match-summary-tournament-sub">
              ${row.playerName ? `<span>vs ${escapeHtml_(row.playerName)}</span>` : '<span></span>'}
              <strong>${escapeHtml_(row.score)}</strong>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function getOpponentGroups_() {
    const fallback = [
      { race: 'ドラゴン', list: ['聖焔龍（フォルティア）', 'ドラゴライダー', '電竜', 'メロウディア'] },
      { race: 'アンドロイド', list: ['メイドロボ', 'アドミラルシップ', 'テックノイズ', '星装（アストロイ）'] },
      { race: 'エレメンタル', list: ['ナチュリア', '鬼刹（きせつ）', '風花森（ふかしん）', '秘饗（バンケット）', 'アルケミクルス'] },
      { race: 'ルミナス', list: ['ロスリス', '白騎士', '愚者愚者（クラウンクラウド）', '蒼ノ刀', '歪祝（エヴァル）'] },
      { race: 'シェイド', list: ['昏き霊園（スレイヴヤード）', 'マディスキア', '炎閻魔（えんえんま）', 'ヴァントム'] },
    ];
    const groups = Array.isArray(window.CATEGORY_GROUPS) ? window.CATEGORY_GROUPS : fallback;
    return groups
      .map(group => ({
        race: String(group?.race || '').trim(),
        list: Array.isArray(group?.list) ? group.list.map(v => String(v || '').trim()).filter(Boolean) : [],
      }))
      .filter(group => group.race);
  }

  function getOpponentRaceByDeck_(deckName) {
    const name = String(deckName || '').trim();
    if (!name) return '';

    const groups = getOpponentGroups_();
    const customMap = readCustomOpponentDecks_();
    const hit = groups.find(group => {
      const raceOther = `${group.race}その他`;
      const baseList = [...(group.list || []), raceOther];
      const customList = customMap[group.race] || [];
      return [...baseList, ...customList].includes(name);
    });

    return hit?.race || 'その他';
  }

  function getMainRaceFromTierValue_(value) {
    const races = Array.isArray(value)
      ? value
      : String(value || '').split(/[,\s、/／]+/);
    const normalized = races.map(race => String(race || '').trim()).filter(Boolean);
    const mainRaces = ['ドラゴン', 'アンドロイド', 'エレメンタル', 'ルミナス', 'シェイド'];
    const mainRace = mainRaces.find(race => normalized.includes(race));
    return mainRace || normalized.find(race => race === '旧神' || race === 'イノセント') || '';
  }

  function getTierItemRace_(item) {
    return getMainRaceFromTierValue_(item?.race || item?.races);
  }

  function readCustomOpponentDecks_() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CUSTOM_OPPONENT_KEY_) || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed).map(([race, list]) => [
        String(race || '').trim(),
        Array.isArray(list) ? [...new Set(list.map(v => String(v || '').trim()).filter(Boolean))] : [],
      ]).filter(([race]) => race));
    } catch (_) {
      return {};
    }
  }

  function writeCustomOpponentDecks_(map) {
    try {
      localStorage.setItem(CUSTOM_OPPONENT_KEY_, JSON.stringify(map || {}));
    } catch (_) {}
  }

  function isAccountDecksReady_() {
    if (!isLoggedIn_()) return false;
    const status = window.AccountSavedDecksSync?.getStatus?.() || {};
    return status.source === 'account' || status.state === 'account';
  }

  function getDeckChoicesEmptyMessage_(type) {
    if (!isLoggedIn_()) {
      return type === 'history'
        ? 'ログイン後に戦績の表示デッキを選択できます。'
        : 'ログイン後にデッキを選択できます。';
    }

    if (!isAccountDecksReady_()) {
      return type === 'history'
        ? '戦績の表示デッキを読み込み中です...'
        : 'デッキを読み込み中です...';
    }

    return type === 'history'
      ? '戦績を表示できる保存デッキがありません。'
      : '使用できる保存デッキがありません。';
  }

  function getEntryDeckEmptyLabel_() {
    if (!isLoggedIn_()) return 'ログインが必要';
    if (!isAccountDecksReady_()) return '読み込み中';
    return '未選択';
  }

  function renderFieldLabelValue_(label, prefix, value, emphasize) {
    if (!label) return;
    const valueHtml = emphasize
      ? `<span class="match-entry-field-required">${escapeHtml_(value)}</span>`
      : escapeHtml_(value);
    label.innerHTML = `${escapeHtml_(prefix)}${valueHtml}`;
  }

  function getRaceColorVar_(race) {
    const colorMap = {
      'ドラゴン': 'var(--race-dragon)',
      'アンドロイド': 'var(--race-android)',
      'エレメンタル': 'var(--race-elemental)',
      'ルミナス': 'var(--race-luminous)',
      'シェイド': 'var(--race-shade)',
      'イノセント': 'var(--race-innocent)',
      '旧神': 'var(--race-accent)',
    };
    return colorMap[String(race || '').trim()] || '#94a3b8';
  }

  function getRaceBgVar_(race) {
    const colorMap = {
      'ドラゴン': 'color-mix(in srgb, var(--race-dragon) 55%, #fff)',
      'アンドロイド': 'color-mix(in srgb, var(--race-android) 55%, #fff)',
      'エレメンタル': 'color-mix(in srgb, var(--race-elemental) 55%, #fff)',
      'ルミナス': 'color-mix(in srgb, var(--race-luminous) 58%, #fff)',
      'シェイド': 'color-mix(in srgb, var(--race-shade) 55%, #fff)',
      'イノセント': 'color-mix(in srgb, var(--race-innocent) 60%, #fff)',
      '旧神': 'color-mix(in srgb, var(--race-accent) 55%, #fff)',
    };
    return colorMap[String(race || '').trim()] || 'color-mix(in srgb, #94a3b8 55%, #fff)';
  }

  function getOpponentRaceStyle_(race) {
    return ` style="--match-opponent-race-color:${getRaceColorVar_(race)};"`;
  }

  function getMatchHistoryRaceStyle_(race) {
    const raceName = String(race || '').trim();
    const bgMap = {
      'ドラゴン': 'rgba(226, 69, 69, .14)',
      'アンドロイド': 'rgba(45, 190, 192, .14)',
      'エレメンタル': 'rgba(42, 183, 106, .14)',
      'ルミナス': 'rgba(232, 200, 43, .16)',
      'シェイド': 'rgba(139, 100, 184, .14)',
      'イノセント': 'rgba(154, 160, 166, .16)',
      '旧神': 'rgba(226, 69, 69, .12)',
    };
    if (!bgMap[raceName]) return '';
    const color = getRaceColorVar_(raceName);
    return ` style="--match-history-race-bg:${bgMap[raceName]};--match-history-race-border:color-mix(in srgb, ${color} 34%, transparent);"`;
  }

  function ensureActiveOpponentRace_() {
    const groups = getOpponentGroups_();
    if (!groups.length) {
      activeOpponentRace_ = '';
      return null;
    }
    const hit = groups.find(group => group.race === activeOpponentRace_);
    if (hit) return hit;
    activeOpponentRace_ = groups[0].race;
    return groups[0];
  }

  function setOpponentDeck_(name) {
    const input = document.getElementById('matchOpponentDeck');
    if (input) input.value = String(name || '').trim();
    renderOpponentLabel_();
    renderOpponentPicker_();
    const dialog = document.getElementById('matchOpponentDialog');
    if (dialog?.open) dialog.close();
  }

  function renderEditOpponentLabel_(form) {
    if (!form) return;

    const input = form.elements.opponentDeck;
    const label = form.querySelector('[data-edit-opponent-label]');
    if (!label) return;

    const value = String(input?.value || '').trim();
    renderFieldLabelValue_(label, '対戦デッキ：', value || '未選択', !value);
  }

  function renderOpponentLabel_() {
    const input = document.getElementById('matchOpponentDeck');
    const value = String(input?.value || '').trim();
    for (const id of ['matchOpponentLabel', 'matchOpponentDesktopLabel']) {
      const label = document.getElementById(id);
      if (label) renderFieldLabelValue_(label, '対戦デッキ：', value || '未選択', !value);
    }
  }

  function addCustomOpponentDeck_(race, name) {
    const raceName = String(race || '').trim();
    const deckName = String(name || '').trim();
    if (!raceName || !deckName) return;

    const customMap = readCustomOpponentDecks_();
    const list = Array.isArray(customMap[raceName]) ? customMap[raceName] : [];
    customMap[raceName] = [...new Set([...list, deckName])];
    writeCustomOpponentDecks_(customMap);
    activeOpponentRace_ = raceName;
    setOpponentDeck_(deckName);
  }

  function getTierDeckTypesFromData_(data) {
    const environments = Array.isArray(data?.environments) ? data.environments : [];
    const latestEnvironment = environments[0];
    const allItems = Array.isArray(data?.items) ? data.items : [];
    const sources = Array.isArray(latestEnvironment?.items) && latestEnvironment.items.length
      ? latestEnvironment.items
      : allItems;
    const raceByDeckName = new Map();

    allItems.forEach(item => {
      const name = String(item?.deckName || '').trim();
      const race = getTierItemRace_(item);
      if (name && race) raceByDeckName.set(name, race);
    });

    const seen = new Set();
    return sources
      .map(item => {
        const name = String(item?.deckName || '').trim();
        return {
          name,
          tier: String(item?.tier || '未分類').trim().toUpperCase() || '未分類',
          race: getTierItemRace_(item) || raceByDeckName.get(name) || '',
          images: name ? window.TierImageSources?.get({
            imageFile: item?.imageFile,
            environmentId: item?.environmentId || latestEnvironment?.environmentId,
          }, name, environments) || [] : [],
        };
      })
      .filter(item => {
        const name = item.name;
        if (!name || seen.has(name)) return false;
        seen.add(name);
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }

  function readTierCacheData_() {
    try {
      const raw = localStorage.getItem(TIER_CACHE_KEY_);
      if (!raw) return null;

      const cache = JSON.parse(raw);
      return cache?.data || cache || null;
    } catch (_) {
      return null;
    }
  }

  function saveTierCacheData_(data) {
    try {
      localStorage.setItem(TIER_CACHE_KEY_, JSON.stringify({
        savedAt: Date.now(),
        data,
      }));
    } catch (_) {}
  }

  function readTierDeckTypes_() {
    const data = readTierCacheData_();
    return data ? getTierDeckTypesFromData_(data) : [];
  }

  async function fetchLatestTierDeckTypes_() {
    const url = new URL(TIER_API_URL_);
    url.searchParams.set('mode', 'tierList');
    url.searchParams.set('force', '1');
    url.searchParams.set('_', String(Date.now()));

    const response = await fetch(url.toString(), { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (!data || data.ok !== true || !Array.isArray(data.items)) {
      throw new Error('Tierデータの形式が不正です');
    }

    saveTierCacheData_(data);
    return getTierDeckTypesFromData_(data);
  }

  async function loadTierDeckTypes_() {
    try {
      return await fetchLatestTierDeckTypes_();
    } catch (error) {
      console.warn('[match-results] Tierデータを取得できませんでした。キャッシュを使用します。', error);
      return [];
    }
  }

  function getTierClassName_(tier) {
    const value = String(tier || '').trim().toLowerCase();
    return /^[a-z0-9_-]+$/.test(value) ? value : 'other';
  }

  function renderTierDeckTypeSections_(items) {
    const order = ['S', 'A', 'B', 'C', 'D', 'E', '未分類'];
    const grouped = new Map();
    items.forEach(item => {
      const tier = item.tier || '未分類';
      if (!grouped.has(tier)) grouped.set(tier, []);
      grouped.get(tier).push(item);
    });

    return Array.from(grouped.keys())
      .sort((a, b) => {
        const ai = order.includes(a) ? order.indexOf(a) : order.length;
        const bi = order.includes(b) ? order.indexOf(b) : order.length;
        return ai - bi || a.localeCompare(b, 'ja');
      })
      .map(tier => `
        <section class="match-opponent-tier-section">
          <h4 class="is-${escapeHtml_(getTierClassName_(tier))}">${escapeHtml_(tier)}ランク</h4>
          <div class="match-opponent-tier-list">
            ${grouped.get(tier).map(item => {
              const fallbackRace = getOpponentRaceByDeck_(item.name);
              const race = item.race || fallbackRace;
              const selectRace = item.race || (fallbackRace === 'その他' ? '' : fallbackRace);
              return `
                <button type="button" class="match-opponent-tier-option" data-opponent-tier-images="${escapeHtml_(JSON.stringify(item.images))}" data-opponent-tier-deck="${escapeHtml_(item.name)}" data-opponent-tier-race="${escapeHtml_(selectRace)}"${getOpponentRaceStyle_(race)}>
                  ${escapeHtml_(item.name)}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      `).join('');
  }

  // サイトのティア表と同じ画像候補を使い、画像がなくてもデッキ名だけで選べる。
  function renderOpponentTierBody_(body, decks) {
    body.innerHTML = renderTierDeckTypeSections_(decks);
    body.querySelectorAll('.match-opponent-tier-option').forEach(button => {
      const sources = JSON.parse(button.dataset.opponentTierImages || '[]');
      delete button.dataset.opponentTierImages;
      if (!sources.length) return;

      const art = document.createElement('img');
      art.className = 'match-opponent-tier-art';
      art.alt = '';
      art.decoding = 'async';
      art.loading = 'lazy';
      // 読み込めるまで非表示にすると遅延読み込みが始まらないため、透明で待つ。
      art.style.visibility = 'hidden';
      const next = () => {
        const source = sources.shift();
        if (!source) {
          art.remove();
          return;
        }
        art.src = source.split('/').map(encodeURIComponent).join('/');
      };
      art.addEventListener('load', () => { art.style.visibility = ''; }, { once: true });
      art.addEventListener('error', next);
      button.prepend(art);
      next();
    });
  }

  function setOpponentTierPanel_(show, root = document.getElementById('matchOpponentPicker')) {
    const button = root?.querySelector('[data-opponent-tier-open]');
    const normal = root?.querySelector('[data-opponent-race-candidates]');
    const tier = root?.querySelector('[data-opponent-tier-candidates]');
    if (!button || !normal || !tier) return null;
    button.setAttribute('aria-pressed', String(show));
    normal.hidden = show;
    tier.hidden = !show;
    return tier;
  }

  // 候補欄だけを切り替え、対戦デッキのモーダルは重ねない。
  async function toggleOpponentTierPanel_(button) {
    const shown = button.getAttribute('aria-pressed') === 'true';
    const root = button.closest('.match-opponent-picker');
    const panel = setOpponentTierPanel_(!shown, root);
    if (!panel || shown) return;
    const body = panel.querySelector('.match-opponent-tier-body');
    if (body.dataset.loaded === 'true' || body.dataset.loading === 'true') return;
    body.dataset.loading = 'true';
    const cached = readTierDeckTypes_();
    if (cached.length) renderOpponentTierBody_(body, cached);
    else body.innerHTML = '<div class="match-opponent-tier-empty">ティア表データを取得中です…</div>';

    const latest = await loadTierDeckTypes_();
    if (!body.isConnected) return;
    body.dataset.loading = 'false';
    const decks = latest.length ? latest : cached;
    body.dataset.loaded = String(decks.length > 0);
    // キャッシュ表示中に選択肢へフォーカスが移った場合は差し替えない。
    if (body.contains(document.activeElement)) return;
    if (decks.length) {
      // 同じキャッシュを表示済みなら画像を張り直さない。
      if (decks !== cached) renderOpponentTierBody_(body, decks);
    } else {
      body.innerHTML = '<div class="match-opponent-tier-empty">ティア表データを取得できませんでした。いったん種族の候補に戻ってから、もう一度お試しください。</div>';
    }
  }

  function selectOpponentTierDeck_(name, race) {
    const raceName = String(race || activeOpponentRace_ || '').trim();
    addCustomOpponentDeck_(raceName, name);
  }


  function deleteCustomOpponentDeck_(race, name) {
    const raceName = String(race || '').trim();
    const deckName = String(name || '').trim();
    if (!raceName || !deckName) return;

    const customMap = readCustomOpponentDecks_();
    const next = (customMap[raceName] || []).filter(item => item !== deckName);
    if (next.length) customMap[raceName] = next;
    else delete customMap[raceName];
    writeCustomOpponentDecks_(customMap);

    const input = document.getElementById('matchOpponentDeck');
    if (input?.value === deckName) input.value = '';
    renderOpponentLabel_();
    renderOpponentPicker_();
  }

  function renderOpponentPicker_() {
    const root = document.getElementById('matchOpponentPicker');
    if (!root) return;

    const groups = getOpponentGroups_();
    const activeGroup = ensureActiveOpponentRace_();
    if (!activeGroup) {
      root.innerHTML = '<div class="match-opponent-empty">選択できる対戦デッキがありません。</div>';
      return;
    }

    const selected = String(document.getElementById('matchOpponentDeck')?.value || '').trim();
    const customMap = readCustomOpponentDecks_();
    const race = activeGroup.race;
    const raceOther = `${race}その他`;
    const baseList = [...(activeGroup.list || [])];
    if (!baseList.includes(raceOther)) baseList.push(raceOther);
    const customList = (customMap[race] || []).filter(name => !baseList.includes(name));
    const raceTabs = groups.map(group => {
      const active = group.race === activeOpponentRace_;
      return `
        <button type="button" class="match-opponent-race-tab${active ? ' is-active' : ''}" data-opponent-race-tab="${escapeHtml_(group.race)}"${getOpponentRaceStyle_(group.race)}>
          ${escapeHtml_(group.race)}
        </button>
      `;
    }).join('');
    const optionButtons = baseList.map(name => `
      <button type="button" class="match-opponent-option${name === selected ? ' is-active' : ''}" data-opponent-name="${escapeHtml_(name)}">
        ${escapeHtml_(name)}
      </button>
    `).join('');
    const customButtons = customList.map(name => `
      <span class="match-opponent-custom-item">
        <button type="button" class="match-opponent-option${name === selected ? ' is-active' : ''}" data-opponent-name="${escapeHtml_(name)}">
          ${escapeHtml_(name)}
        </button>
        <button type="button" class="match-opponent-delete" data-opponent-delete="${escapeHtml_(name)}" data-opponent-race="${escapeHtml_(race)}" aria-label="${escapeHtml_(name)}を削除">×</button>
      </span>
    `).join('');

    root.innerHTML = `
      <div class="match-opponent-race-tabs" role="tablist" aria-label="対戦デッキの種族">
        ${raceTabs}
        <button type="button" class="match-opponent-race-tab match-opponent-tier-open" data-opponent-tier-open aria-pressed="false" aria-controls="matchOpponentTierCandidates"><img class="match-opponent-tier-icon" src="img/icons/header_icon_5.webp" alt="" width="24" height="24" decoding="async"><span>ティア表から選ぶ</span></button>
      </div>
      <section class="match-opponent-race" id="matchOpponentRaceCandidates" data-opponent-race-candidates${getOpponentRaceStyle_(race)}>
        <div class="match-opponent-options">
          ${optionButtons}
          ${customButtons}
        </div>
        <div class="match-opponent-add">
          <input type="text" data-opponent-add-input="${escapeHtml_(race)}" placeholder="${escapeHtml_(race)}のデッキ名を追加" maxlength="40" autocomplete="off">
          <button type="button" data-opponent-add="${escapeHtml_(race)}">追加</button>
        </div>
      </section>
      <section class="match-opponent-tier-candidates" id="matchOpponentTierCandidates" data-opponent-tier-candidates aria-label="ティア表の候補" hidden>
        <div class="match-opponent-tier-body" aria-live="polite"></div>
        <p class="match-opponent-tier-credit">Tier表作成：神託のメソロギアDiscordコミュニティ「クラナンダ」</p>
      </section>
    `;
  }

    function getEditOpponentRace_(form) {
    const groups = getOpponentGroups_();
    const savedRace = String(form?.dataset?.editOpponentRace || '').trim();
    if (groups.some(group => group.race === savedRace)) return savedRace;

    const selected = String(form?.elements?.opponentDeck?.value || '').trim();
    const hit = groups.find(group => {
      const raceOther = `${group.race}その他`;
      return [...(group.list || []), raceOther].includes(selected);
    });

    return hit?.race || groups[0]?.race || '';
  }

  function setEditOpponentDeck_(form, name) {
    if (!form) return;

    const input = form.elements.opponentDeck;
    if (input) input.value = String(name || '').trim();

    renderEditOpponentLabel_(form);
    const dialog = form.querySelector('[data-edit-opponent-dialog]');
    if (dialog?.open) dialog.close();
  }

  function addEditCustomOpponentDeck_(form, race, name) {
    const raceName = String(race || '').trim();
    const deckName = String(name || '').trim();
    if (!form || !raceName || !deckName) return;

    const customMap = readCustomOpponentDecks_();
    const list = Array.isArray(customMap[raceName]) ? customMap[raceName] : [];
    customMap[raceName] = [...new Set([...list, deckName])];
    writeCustomOpponentDecks_(customMap);

    form.dataset.editOpponentRace = raceName;
    setEditOpponentDeck_(form, deckName);
  }

  function deleteEditCustomOpponentDeck_(form, race, name) {
    const raceName = String(race || '').trim();
    const deckName = String(name || '').trim();
    if (!form || !raceName || !deckName) return;

    const customMap = readCustomOpponentDecks_();
    const next = (customMap[raceName] || []).filter(item => item !== deckName);
    if (next.length) customMap[raceName] = next;
    else delete customMap[raceName];
    writeCustomOpponentDecks_(customMap);

    const input = form.elements.opponentDeck;
    if (input?.value === deckName) input.value = '';

    renderEditOpponentPicker_(form);
  }

  function renderEditOpponentPicker_(form) {
    if (!form) return;

    const root = form.querySelector('[data-edit-opponent-picker]');
    if (!root) return;

    const groups = getOpponentGroups_();
    if (!groups.length) {
      root.innerHTML = '<div class="match-opponent-empty">選択できる対戦デッキがありません。</div>';
      return;
    }

    const selected = String(form.elements.opponentDeck?.value || '').trim();
    const customMap = readCustomOpponentDecks_();
    const activeRace = getEditOpponentRace_(form);
    form.dataset.editOpponentRace = activeRace;

    const activeGroup = groups.find(group => group.race === activeRace) || groups[0];
    const race = activeGroup.race;
    const raceOther = `${race}その他`;
    const baseList = [...(activeGroup.list || [])];
    if (!baseList.includes(raceOther)) baseList.push(raceOther);

    const customList = (customMap[race] || []).filter(name => !baseList.includes(name));

    const raceTabs = groups.map(group => {
      const active = group.race === activeRace;
      return `
        <button type="button" class="match-opponent-race-tab${active ? ' is-active' : ''}" data-edit-opponent-race-tab="${escapeHtml_(group.race)}"${getOpponentRaceStyle_(group.race)}>
          ${escapeHtml_(group.race)}
        </button>
      `;
    }).join('');

    const optionButtons = baseList.map(name => `
      <button type="button" class="match-opponent-option${name === selected ? ' is-active' : ''}" data-edit-opponent-name="${escapeHtml_(name)}">
        ${escapeHtml_(name)}
      </button>
    `).join('');

    const customButtons = customList.map(name => `
      <span class="match-opponent-custom-item">
        <button type="button" class="match-opponent-option${name === selected ? ' is-active' : ''}" data-edit-opponent-name="${escapeHtml_(name)}">
          ${escapeHtml_(name)}
        </button>
        <button type="button" class="match-opponent-delete" data-edit-opponent-delete="${escapeHtml_(name)}" data-edit-opponent-race="${escapeHtml_(race)}" aria-label="${escapeHtml_(name)}を削除">×</button>
      </span>
    `).join('');

    root.innerHTML = `
      <div class="match-opponent-race-tabs" role="tablist" aria-label="対戦デッキの種族">
        ${raceTabs}
        <button type="button" class="match-opponent-race-tab match-opponent-tier-open" data-opponent-tier-open aria-pressed="false"><img class="match-opponent-tier-icon" src="img/icons/header_icon_5.webp" alt="" width="24" height="24" decoding="async"><span>ティア表から選ぶ</span></button>
      </div>
      <section class="match-opponent-race" data-opponent-race-candidates${getOpponentRaceStyle_(race)}>
        <div class="match-opponent-options">
          ${optionButtons}
          ${customButtons}
        </div>
        <div class="match-opponent-add">
          <input type="text" data-edit-opponent-add-input="${escapeHtml_(race)}" placeholder="${escapeHtml_(race)}のデッキ名を追加" maxlength="40" autocomplete="off">
          <button type="button" data-edit-opponent-add="${escapeHtml_(race)}">追加</button>
        </div>
      </section>
      <section class="match-opponent-tier-candidates" data-opponent-tier-candidates aria-label="ティア表の候補" hidden>
        <div class="match-opponent-tier-body" aria-live="polite"></div>
        <p class="match-opponent-tier-credit">Tier表作成：神託のメソロギアDiscordコミュニティ「クラナンダ」</p>
      </section>
    `;
  }

  function getDecks_() {
    if (!isAccountDecksReady_()) return [];

    try {
      return window.SavedDeckStore?.list?.() || [];
    } catch (_) {
      return [];
    }
  }

  function getActiveDeck_() {
    const decks = getDecks_();
    return decks[activeDeckIndex_] || null;
  }

  function getDeckMainCd_(deck) {
    const main = String(deck?.m || '').trim();
    if (main && deck?.cardCounts?.[main]) return main;
    return Object.keys(deck?.cardCounts || {})[0] || '00000';
  }

  function getDeckRace_(deck) {
    const byCode = {
      1: 'ドラゴン',
      2: 'アンドロイド',
      3: 'エレメンタル',
      4: 'ルミナス',
      5: 'シェイド',
    };
    const fromCode = byCode[Number(deck?.g || 0)] || '';
    if (fromCode) return fromCode;

    const mainCd = getDeckMainCd_(deck);
    const card = (window.cards || window.CARDS || []).find?.(item => String(item?.cd || item?.id || '') === mainCd);
    return String(card?.race || '').trim();
  }

  function getDeckRaceStyle_(deck) {
    const race = getDeckRace_(deck);
    const colorMap = {
      'ドラゴン': 'var(--race-dragon)',
      'アンドロイド': 'var(--race-android)',
      'エレメンタル': 'var(--race-elemental)',
      'ルミナス': 'var(--race-luminous)',
      'シェイド': 'var(--race-shade)',
      'イノセント': 'var(--race-innocent)',
    };
    const color = colorMap[race] || '';
    return color ? ` style="--match-deck-race-color:${color};"` : '';
  }

  function getDeckCardTotal_(deck) {
    return Object.values(deck?.cardCounts || {}).reduce((sum, count) => {
      return sum + Math.max(0, Number(count || 0) || 0);
    }, 0);
  }

  function normalizeCardCode_(code) {
    const raw = String(code || '').trim();
    return raw ? raw.padStart(5, '0') : '00000';
  }

  function formatDate_(raw) {
    const value = String(raw || '').trim();
    if (!value) return '日付なし';

    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
    }

    return value.replace(/-/g, '/');
  }

  function formatCompactDate_(date = new Date()) {
    return [
      date.getFullYear(),
      pad2_(date.getMonth() + 1),
      pad2_(date.getDate()),
    ].join('');
  }

  function sanitizeFileName_(value) {
    const name = String(value || '').trim() || 'deck';
    return name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40);
  }

  function getMatchId_(match) {
    return String(match?.matchId || match?.id || match?.uuid || '').trim();
  }

  function getMatchDeckId_(match) {
    return String(match?.deckId || '').trim();
  }

  function resultLabel_(value) {
    return String(value || '').toLowerCase() === 'win' ? '勝ち' : '負け';
  }

  function getHistoryAccountKey_() {
    if (!isLoggedIn_()) return '';
    const auth = window.Auth;
    return String(auth.user.userId || auth.user.username || auth.user.gameUserId || auth.token).trim();
  }

  function refreshRecentMatches_(afterSave = false) {
    const root = document.getElementById('recentMatchList');
    // 左欄を表示しない端末では、履歴の取得方法を変えない。
    if (!root?.getClientRects().length || !isLoggedIn_()) return;
    if (!afterSave && matchesLoaded_ && !matchesDirty_) return;
    return loadMatches_({ replacePending: afterSave });
  }

  function renderRecentMatches_() {
    const root = document.getElementById('recentMatchList');
    if (!root) return;

    const failed = isLoggedIn_() && matchesLoadFailed_ && !matchesLoading_;
    const error = document.getElementById('recentMatchError');
    if (error) error.hidden = !failed;
    if (failed && !cachedMatches_.length) {
      root.innerHTML = '';
      return;
    }

    const decks = new Map(getDecks_().map(deck => [String(deck?.id || ''), deck?.name]));
    const recent = sortMatchRowsByTime_(cachedMatches_).slice(0, RECENT_MATCH_LIMIT_);
    let message = '';
    if (!isLoggedIn_()) message = 'ログインすると直近10戦を表示します。';
    else if (!recent.length) {
      if (matchesLoading_) message = '戦績を読み込み中…';
      else if (matchesLoaded_) message = 'まだ戦績がありません。';
      else message = '直近の戦績を表示します。';
    }
    if (message) {
      root.innerHTML = `<div class="today-match-empty">${escapeHtml_(message)}</div>`;
      return;
    }

    root.innerHTML = recent.map(({ item }) => {
      const deckName = decks.get(getMatchDeckId_(item)) || item.deckName || 'デッキ名不明';
      const opponent = item.opponentDeck || item.opponent || '対面未入力';
      const result = String(item.result || '').toLowerCase();
      return `
        <article class="today-match-item">
          <div class="today-match-decks">
            <span class="today-match-own" title="${escapeHtml_(deckName)}">${escapeHtml_(deckName)}</span>
            <span class="today-match-vs">vs</span>
            <span class="today-match-opponent" title="${escapeHtml_(opponent)}">${escapeHtml_(opponent)}</span>
          </div>
          <strong class="today-match-result is-${escapeHtml_(result)}">${escapeHtml_(resultLabel_(result))}</strong>
        </article>
      `;
    }).join('');
  }

  function priorityLabel_(value) {
    return String(value || '').toLowerCase() === 'self' ? '先攻' : '後攻';
  }

  function getStatusLabel_() {
    if (!isLoggedIn_()) return 'ログインすると、アカウントに保存されたデッキを表示します。';

    const status = window.AccountSavedDecksSync?.getStatus?.();
    if (status?.syncing || status?.state === 'syncing') return 'アカウントデータを読み込み中...';
    if (status?.source === 'account' || status?.state === 'account') return 'アカウントデータの保存デッキを表示中です。';
    return '保存デッキを表示中です。';
  }

  function normalizeMatches_(res) {
    const candidates = [res?.matches, res?.results, res?.items, res?.list, res?.data];
    const list = candidates.find(Array.isArray);
    return Array.isArray(list) ? list : [];
  }

  function isInputTabActive_() {
    return !!document.querySelector('[data-match-panel="input"].is-active:not([hidden])');
  }

  function isHistoryViewActive_() {
    return !!document.querySelector('[data-match-view-panel="history"].is-active:not([hidden])');
  }

  function getSummaryOpponentKey_(match) {
    return String(match?.opponentDeck || match?.opponent || '未指定');
  }

  function buildSummaryFromMatches_(matches) {
    const list = Array.isArray(matches) ? matches : [];
    const total = list.length;
    let wins = 0;
    let losses = 0;
    const byOpponent = Object.create(null);
    const byOpponentRace = {};

    list.forEach(match => {
      const result = String(match?.result || '').toLowerCase();
      const key = getSummaryOpponentKey_(match);
      const race = getOpponentRaceByDeck_(key) || 'その他';
      byOpponent[key] = byOpponent[key] || { total: 0, wins: 0, losses: 0 };
      byOpponent[key].total += 1;
      byOpponentRace[race] = byOpponentRace[race] || { total: 0, wins: 0, losses: 0 };
      byOpponentRace[race].total += 1;

      if (result === 'win') {
        wins += 1;
        byOpponent[key].wins += 1;
        byOpponentRace[race].wins += 1;
      } else if (result === 'lose') {
        losses += 1;
        byOpponent[key].losses += 1;
        byOpponentRace[race].losses += 1;
      }
    });

    Object.keys(byOpponent).forEach(key => {
      const item = byOpponent[key];
      item.winRate = item.total ? item.wins / item.total : 0;
    });
    Object.keys(byOpponentRace).forEach(key => {
      const item = byOpponentRace[key];
      item.winRate = item.total ? item.wins / item.total : 0;
    });

    return {
      ok: true,
      total,
      wins,
      losses,
      winRate: total ? wins / total : 0,
      byOpponent,
      byOpponentRace,
    };
  }

  function getVisibleMatches_() {
    let matches = getVisibleMatchesBeforeDateFilter_();
    // デッキを選んでから最新の対戦を取り、その範囲を期間や大会でさらに絞る。
    if (summaryRecentOnly_ && matches.length > MATCH_SUMMARY_RECENT_LIMIT_) {
      matches = sortMatchRowsByTime_(matches).slice(0, MATCH_SUMMARY_RECENT_LIMIT_).map(row => row.item);
    }
    return matches
      .filter(isMatchInSummaryDateRange_)
      .filter(isMatchInSummaryTournament_);
  }

  function getVisibleMatchesBeforeDateFilter_() {
    if (activeScope_ !== 'deck') return cachedMatches_.slice();
    const deckId = getScopeDeckId_();
    if (!deckId) return [];
    return cachedMatches_.filter(match => String(match?.deckId || '') === deckId);
  }

  function updateCachedMatch_(matchId, patch) {
    const id = String(matchId || '').trim();
    if (!id) return;
    cachedMatches_ = cachedMatches_.map(item => (
      getMatchId_(item) === id ? Object.assign({}, item, patch, { matchId: id }) : item
    ));
  }

  function isMatchUpdateUnsupported_(res) {
    const error = String(res?.error || res?.message || '').toLowerCase();
    return !!error && (
      error.includes('unknown') ||
      error.includes('unsupported') ||
      error.includes('not implemented') ||
      error.includes('invalid mode') ||
      error.includes('mode') ||
      error.includes('action')
    );
  }

  function renderStatus_() {
    const status = document.getElementById('match-results-status');
    if (status) status.textContent = getStatusLabel_();
  }

  function buildDeckPeekEntries_(deck) {
    const entries = Object.entries(deck?.cardCounts || {})
      .map(([code, count]) => [normalizeCardCode_(code), Math.max(0, Number(count || 0) || 0)])
      .filter(([, count]) => count > 0);
    const cardMap = window.cardMap || {};
    return window.sortCardEntries?.(entries, cardMap) || entries;
  }

  function ensureMatchDeckPeekOverlay_() {
    let overlay = document.getElementById('match-deckpeek-overlay');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'match-deckpeek-overlay';
    overlay.innerHTML = `
      <div class="match-deckpeek-inner">
        <div class="match-deckpeek-list"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    return overlay;
  }

  function hideMatchDeckPeek_() {
    const overlay = document.getElementById('match-deckpeek-overlay');
    if (!overlay) return;
    overlay.style.display = 'none';
    overlay.classList.remove('is-summary-deck-peek');
    overlay.style.left = '';
    overlay.style.top = '';
    overlay.style.right = '';
    overlay.style.bottom = '';
    overlay.style.width = '';
    delete overlay.dataset.deckIndex;
  }

  function renderMatchDeckPeek_(list, deck) {
    const entries = buildDeckPeekEntries_(deck);
    if (!entries.length) {
      list.innerHTML = '<div class="match-deckpeek-empty">デッキが空です</div>';
      return;
    }

    list.innerHTML = entries.map(([code, count]) => {
      const cd = normalizeCardCode_(code);
      return `
        <div class="deck-entry" data-cd="${escapeHtml_(cd)}">
          <img src="img/cards/${escapeHtml_(cd)}.webp" alt="" loading="lazy" onerror="this.src='img/cards/00000.webp'">
          <div class="count-badge">x${count}</div>
        </div>
      `;
    }).join('');
  }

  function showMatchDeckPeek_(index, thumbEl) {
    const decks = getDecks_();
    const deck = decks[index];
    if (!deck || !thumbEl) return;

    const overlay = ensureMatchDeckPeekOverlay_();
    const list = overlay.querySelector('.match-deckpeek-list');
    if (!list) return;

    overlay.dataset.deckIndex = String(index);
    renderMatchDeckPeek_(list, deck);
    const isSummaryDeckPeek = !!thumbEl.closest('.match-summary-deck-modal, .match-summary-deck-actions');
    overlay.classList.toggle('is-summary-deck-peek', isSummaryDeckPeek);
    overlay.style.display = 'block';
    overlay.style.left = '';
    overlay.style.top = '';
    overlay.style.right = '8px';
    overlay.style.bottom = '20px';
    overlay.style.width = '';

    const choices = thumbEl.closest('.match-entry-deck-choices') || thumbEl;
    const rect = thumbEl.getBoundingClientRect();
    const margin = 8;
    // 戦績概要と選択画面では、同じ4列のプレビュー幅を使う。
    const compactModal = matchMedia('(max-width: 768px)').matches;
    const summaryWidth = Math.min(compactModal ? 420 : 460, window.innerWidth - (compactModal ? 28 : 32));
    const maxWidth = isSummaryDeckPeek
      ? summaryWidth
      : Math.min(Math.max(200, choices.getBoundingClientRect().width), 360, window.innerWidth - margin * 2);
    overlay.style.width = `${maxWidth}px`;

    const overlayWidth = overlay.offsetWidth || maxWidth;
    const overlayHeight = overlay.offsetHeight || 0;
    let left = rect.left;
    let top = rect.bottom + margin;

    if (left + overlayWidth > window.innerWidth - margin) {
      left = window.innerWidth - margin - overlayWidth;
    }
    if (left < margin) left = margin;
    if (top + overlayHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - overlayHeight - margin);
    }
    if (top < margin) top = margin;

    overlay.style.left = `${left}px`;
    overlay.style.top = `${top}px`;
    overlay.style.right = 'auto';
    overlay.style.bottom = 'auto';
  }

  function renderLoginRequired_(root) {
    root.innerHTML = `
      <div class="match-empty">
        <div>戦績ページはログイン後に表示できます。</div>
        <div class="match-login-actions">
          <button type="button" class="btn primary" data-open="authLoginModal" data-auth-entry="login">ログイン</button>
          <button type="button" class="btn ghost" data-open="authLoginModal" data-auth-entry="signup">新規登録</button>
        </div>
      </div>
    `;
  }

  function renderDeckCard_(deck, index) {
    const mainCd = getDeckMainCd_(deck);
    const name = String(deck?.name || '').trim() || `デッキ${index + 1}`;
    const total = getDeckCardTotal_(deck);
    const date = formatDate_(deck?.date);
    const active = activeScope_ === 'deck' && index === activeDeckIndex_;
    const raceStyle = getDeckRaceStyle_(deck);

    return `
      <button type="button" class="match-deck-card${active ? ' is-active' : ''}" data-deck-index="${index}"${raceStyle}>
        <span class="match-deck-thumb">
          <img src="img/cards/${escapeHtml_(mainCd)}.webp" alt="" loading="lazy" onerror="this.src='img/cards/00000.webp'">
        </span>
        <span class="match-deck-body">
          <span class="match-deck-title">
            <span class="match-deck-name">${escapeHtml_(name)}</span>
          </span>
          <span class="match-deck-meta" aria-label="デッキ情報">
            <span class="match-deck-chip">${total}枚</span>
            <span class="match-deck-chip">${escapeHtml_(date)}</span>
          </span>
        </span>
      </button>
    `;
  }

  function ensureSummaryDeckSelectModal_() {
    let modal = document.getElementById('matchSummaryDeckSelectModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'matchSummaryDeckSelectModal';
    modal.className = 'match-summary-deck-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="match-summary-deck-modal-backdrop" data-match-summary-deck-select-close></div>
      <div class="match-summary-deck-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="matchSummaryDeckSelectTitle">
        <div class="match-summary-deck-modal-head">
          <h3 id="matchSummaryDeckSelectTitle">デッキ選択</h3>
          <button type="button" class="match-summary-deck-modal-close" data-match-summary-deck-select-close aria-label="閉じる">×</button>
        </div>
        <div class="match-summary-deck-modal-body" id="matchSummaryDeckSelectOptions"></div>
      </div>
    `;
    document.body.appendChild(modal);
    return modal;
  }

  function renderSummaryDeckSelectOptions_() {
    const root = document.getElementById('matchSummaryDeckSelectOptions');
    if (!root) return;

    const decks = getDecks_();
    const overallActive = activeScope_ !== 'deck';
    const overallHtml = `
      <div class="match-summary-deck-option${overallActive ? ' is-active' : ''}">
        <button type="button" class="match-summary-deck-option-main" data-match-summary-deck-option="-1">
          <span class="match-summary-deck-option-thumb">
            <img src="img/cards/00000.webp" alt="" loading="lazy" onerror="this.src='img/cards/00000.webp'">
          </span>
          <span class="match-summary-deck-option-body">
            <span class="match-summary-deck-option-name">全体</span>
            <span class="match-summary-deck-option-meta">すべての戦績</span>
          </span>
        </button>
      </div>
    `;
    const deckHtml = decks.map((deck, index) => {
      const mainCd = getDeckMainCd_(deck);
      const name = String(deck?.name || '').trim() || `デッキ${index + 1}`;
      const total = getDeckCardTotal_(deck);
      const active = activeScope_ === 'deck' && activeDeckIndex_ === index;
      const raceStyle = getDeckRaceStyle_(deck);
      return `
        <div class="match-summary-deck-option${active ? ' is-active' : ''}"${raceStyle}>
          <button type="button" class="match-summary-deck-option-main" data-match-summary-deck-option="${index}">
            <span class="match-summary-deck-option-thumb">
              <img src="img/cards/${escapeHtml_(mainCd)}.webp" alt="" loading="lazy" onerror="this.src='img/cards/00000.webp'">
            </span>
            <span class="match-summary-deck-option-body">
              <span class="match-summary-deck-option-name">${escapeHtml_(name)}</span>
              <span class="match-summary-deck-option-meta">${total}枚</span>
            </span>
          </button>
          <button type="button" class="match-summary-deck-peek-button" data-match-summary-deck-peek-index="${index}"
            aria-label="${escapeHtml_(name)}のデッキリストを表示" title="デッキリストを表示">
            <img src="img/icons/deckicon.webp" alt="" width="26" height="26">
          </button>
        </div>
      `;
    }).join('');

    root.innerHTML = overallHtml + (deckHtml || '<div class="match-summary-deck-option-empty">保存デッキがありません。</div>');
  }

  function openSummaryDeckSelectModal_(trigger) {
    const modal = ensureSummaryDeckSelectModal_();
    summaryDeckSelectLastFocus_ = trigger || document.activeElement;
    renderSummaryDeckSelectOptions_();
    modal.hidden = false;
    requestAnimationFrame(() => {
      const active = modal.querySelector('.match-summary-deck-option.is-active .match-summary-deck-option-main');
      const first = modal.querySelector('.match-summary-deck-option-main, .match-summary-deck-modal-close');
      (active || first)?.focus?.();
    });
  }

  function closeSummaryDeckSelectModal_() {
    const modal = document.getElementById('matchSummaryDeckSelectModal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    try {
      summaryDeckSelectLastFocus_?.focus?.({ preventScroll: true });
    } catch (_) {}
  }

  function selectSummaryDeckFromModal_(index) {
    const decks = getDecks_();
    if (index >= 0 && decks[index]) {
      activeDeckIndex_ = index;
      activeScope_ = 'deck';
    } else {
      activeDeckIndex_ = -1;
      activeScope_ = 'overall';
    }
    summaryChartExpanded_ = false;
    summaryOpponentHistoryFilter_ = '';
    closeSummaryDeckSelectModal_();
    renderDecks_();
    renderCurrentMatches_();
    document.querySelector('.match-summary-grid .match-summary-deck-switch')?.focus({ preventScroll: true });
  }

  // タッチは標準のスワイプを使い、マウスで横に動かしたときだけ選択を抑止する。
  function initEntryDeckDrag_() {
    const root = document.getElementById('matchEntryDeckChoices');
    if (!root) return;

    let pointer = null;
    let suppressClick = false;
    const finish = event => {
      if (pointer?.id !== event.pointerId) return;
      pointer = null;
      root.classList.remove('is-dragging');
    };

    root.addEventListener('pointerdown', event => {
      suppressClick = false;
      if (event.pointerType !== 'mouse' || event.button !== 0 || root.scrollWidth <= root.clientWidth + 1) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, left: root.scrollLeft };
    });
    window.addEventListener('pointermove', event => {
      if (pointer?.id !== event.pointerId) return;
      if (!(event.buttons & 1)) {
        finish(event);
        return;
      }

      const dx = event.clientX - pointer.x;
      if (!suppressClick) {
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(event.clientY - pointer.y)) return;
        suppressClick = true;
        root.setPointerCapture(event.pointerId);
        root.classList.add('is-dragging');
      }
      event.preventDefault();
      root.scrollLeft = pointer.left - dx;
    }, { passive: false });

    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    root.addEventListener('lostpointercapture', finish);
    root.addEventListener('dragstart', event => {
      if (pointer) event.preventDefault();
    });
    root.addEventListener('click', event => {
      if (!suppressClick || event.detail === 0) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }

  // 両端のボタンは横に入り切らない場合だけ表示する。
  function initEntryDeckArrows_() {
    const root = document.getElementById('matchEntryDeckChoices');
    const rail = root?.closest('.match-entry-deck-rail');
    const left = rail?.querySelector('[data-entry-deck-arrow="-1"]');
    const right = rail?.querySelector('[data-entry-deck-arrow="1"]');
    if (!left || !right) return;

    const desktop = matchMedia('(min-width: 769px)');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      const visible = desktop.matches && rail.clientWidth > 0
        && root.scrollWidth > rail.clientWidth + 1;
      left.hidden = right.hidden = !visible;
      // スナップ位置とスクロール端の数pxの差を吸収する。
      const edgeTolerance = 3;
      left.setAttribute('aria-disabled', String(!visible || root.scrollLeft <= edgeTolerance));
      right.setAttribute('aria-disabled', String(!visible || root.scrollLeft + root.clientWidth >= root.scrollWidth - edgeTolerance));
    };

    const move = (button, direction) => {
      if (button.getAttribute('aria-disabled') === 'true') return;
      const firstCard = root.querySelector('.match-entry-deck-choice');
      if (!firstCard) return;
      const gap = parseFloat(getComputedStyle(root).columnGap) || 0;
      root.scrollBy({
        left: direction * (firstCard.getBoundingClientRect().width + gap),
        behavior: reducedMotion.matches ? 'instant' : 'smooth',
      });
      update();
    };

    left.addEventListener('click', () => move(left, -1));
    right.addEventListener('click', () => move(right, 1));
    root.addEventListener('scroll', update, { passive: true });
    root.addEventListener('scrollend', update, { passive: true });
    desktop.addEventListener('change', update);
    const resize = new ResizeObserver(update);
    resize.observe(rail);
    resize.observe(root);
    new MutationObserver(update).observe(root, { childList: true });
    update();
  }

  function renderEntryDeckChoices_() {
    const root = document.getElementById('matchEntryDeckChoices');
    if (!root) return;

    const decks = getDecks_();
    const editChoiceHtml = `
      <a class="match-entry-deck-choice match-entry-deck-edit-choice" href="deckmaker.html#saved-deck" aria-label="保存デッキを追加・編集">
        <span class="match-entry-deck-card match-entry-deck-edit-card">
          <span class="match-entry-deck-edit-title">保存デッキ</span>
          <span class="match-entry-deck-edit-text">追加・編集</span>
        </span>
      </a>
    `;
    if (!decks.length) {
      root.innerHTML = `<div class="match-entry-deck-empty">${escapeHtml_(getDeckChoicesEmptyMessage_('entry'))}</div>${editChoiceHtml}`;
      return;
    }

    root.innerHTML = decks.map((deck, index) => {
      const mainCd = getDeckMainCd_(deck);
      const name = String(deck?.name || '').trim() || `デッキ${index + 1}`;
      const total = getDeckCardTotal_(deck);
      const checked = index === activeDeckIndex_ ? ' checked' : '';
      const raceStyle = getDeckRaceStyle_(deck);
      return `
        <label class="match-entry-deck-choice">
          <input type="radio" name="entryDeckIndex" value="${index}"${checked}>
          <span class="match-entry-deck-card"${raceStyle}>
            <span class="match-entry-deck-thumb" role="button" tabindex="0" data-match-deck-peek-index="${index}" aria-label="${escapeHtml_(name)}のデッキリストを表示">
              <img src="img/cards/${escapeHtml_(mainCd)}.webp" alt="" loading="lazy" onerror="this.src='img/cards/00000.webp'">
              <span class="thumb-deckpeek-badge" aria-hidden="true">
                <img src="img/icons/deckicon.webp" alt="">
              </span>
            </span>
            <span class="match-entry-deck-text">
              <span class="match-entry-deck-name">${escapeHtml_(name)}</span>
              <span class="match-entry-deck-meta">${total}枚</span>
            </span>
          </span>
        </label>
      `;
    }).join('') + editChoiceHtml;
  }

  function renderEntryDeckLabel_() {
    const label = document.getElementById('matchEntryDeckLabel');
    if (!label) return;
    const deck = getActiveDeck_();
    const name = String(deck?.name || '').trim();
    const value = name || getEntryDeckEmptyLabel_();
    renderFieldLabelValue_(label, '現在のデッキ：', value, value === '未選択');
  }

  function getHistoryRateTitle_() {
    const deck = getActiveDeck_();
    const name = String(deck?.name || '').trim();
    return activeScope_ === 'deck' && name ? `『${name}』勝率` : '全体勝率';
  }

  function renderDecks_() {
    renderStatus_();
    if (!isLoggedIn_()) {
      activeDeckIndex_ = -1;
      activeScope_ = 'overall';
      renderEntryDeckChoices_();
      updateHistoryActions_();
      updateEntryState_();
      renderEmptyHistory_('ログイン後に戦績を表示できます。');
      return;
    }

    const decks = getDecks_();
    if (!decks.length) {
      activeDeckIndex_ = -1;
      activeScope_ = 'overall';
      renderEntryDeckChoices_();
      updateHistoryActions_();
      updateEntryState_();
      renderCurrentMatches_();
      return;
    }

    if (!decks[activeDeckIndex_]) {
      activeDeckIndex_ = -1;
      activeScope_ = 'overall';
    }
    renderEntryDeckChoices_();
    updateHistoryActions_();
    updateEntryState_();
  }

  function getScopeDeckId_() {
    if (activeScope_ !== 'deck') return '';
    return getActiveDeck_()?.id || '';
  }

  function isCurrentHistoryLoaded_() {
    return matchesLoaded_;
  }

  function getScopeLabel_() {
    if (activeScope_ !== 'deck') return '全体';
    const deck = getActiveDeck_();
    return String(deck?.name || '').trim() || '名称未設定';
  }

  function updateScopeTitle_() {
    updateHistoryActions_();
  }

  function getSummaryDeckMeta_() {
    const summaryDeck = activeScope_ === 'deck' ? getActiveDeck_() : null;
    const summaryDeckName = summaryDeck
      ? String(summaryDeck?.name || '').trim() || '名称未設定'
      : '全体';
    const summaryMainCd = summaryDeck ? getDeckMainCd_(summaryDeck) : '00000';
    const summaryRaceStyle = summaryDeck ? getDeckRaceStyle_(summaryDeck) : '';
    return { summaryDeckName, summaryMainCd, summaryRaceStyle };
  }

  function renderSummaryDeckSwitchHtml_(name, code) {
    return `
      <button type="button" class="match-summary-deck-switch" data-match-summary-deck-select aria-haspopup="dialog" title="${escapeHtml_(name)}">
        <span class="match-summary-thumb"><img src="img/cards/${escapeHtml_(code)}.webp" alt="" loading="lazy" onerror="this.src='img/cards/00000.webp'"></span>
        <span class="match-summary-deck-copy">
          <span class="match-summary-deck-caption">表示するデッキ</span>
          <strong class="match-summary-title">${escapeHtml_(name)}</strong>
        </span>
        <svg class="match-summary-deck-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>
      </button>
    `;
  }

  // 横幅のある画面ではグラフを左欄へ、集計操作をデッキ概要へ移す。
  const desktopOpponentLayout_ = matchMedia('(min-width: 1024px)');

  function placeOpponentStats_() {
    const root = document.getElementById('matchSummary');
    const aside = document.getElementById('matchDesktopOpponentStats');
    const overview = root?.querySelector('.match-summary-grid');
    if (!overview || !aside) return;
    const desktop = desktopOpponentLayout_.matches;
    aside.closest('.match-results-layout')?.classList.toggle('has-match-sidebar', desktop);
    const graph = root.querySelector('.match-summary-chart-panels') || aside.querySelector('.match-summary-chart-panels');
    const heading = graph?.querySelector('.match-opponent-stats-heading');
    if (!heading) return;
    const controls = overview.querySelector('.match-summary-controls');
    const actions = heading.querySelector('.match-opponent-stats-actions') || controls?.querySelector('.match-opponent-stats-actions');
    const status = graph.querySelector('.match-summary-filter-status') || controls?.querySelector('.match-summary-filter-status');
    const title = heading.querySelector('.match-opponent-stats-title-static, .match-opponent-stats-title > span');

    if (desktop) {
      if (title) title.textContent = '対面別戦績';
      if (actions && !controls) {
        const wrapper = document.createElement('div');
        wrapper.className = 'match-summary-controls';
        wrapper.append(actions);
        if (status) wrapper.append(status);
        overview.append(wrapper);
      }
      if (graph.parentElement !== aside) aside.replaceChildren(graph);
    } else {
      if (title) title.textContent = 'グラフ';
      if (controls && actions) {
        heading.append(actions);
        if (status) heading.after(status);
        controls.remove();
      }
      if (graph.parentElement !== root) root.append(graph);
      aside.replaceChildren();
    }
    // 左欄ではすべて表示し、元の位置では従来の折りたたみ状態を復元する。
    const extraRows = graph.querySelector('#matchOpponentExtraRows');
    if (extraRows) extraRows.hidden = !desktop && !summaryChartExpanded_;
    root.classList.toggle('is-opponents-in-aside', desktop);
  }

  function renderSummaryPlaceholder_(message) {
    const root = document.getElementById('matchSummary');
    if (!root) return;

    const placeholderKey = [
      activeScope_,
      summaryRecentOnly_,
      getScopeDeckId_(),
      summaryEnvironmentFilterId_,
      summaryDateFilterFrom_,
      summaryDateFilterTo_,
      summaryTournamentFilterName_,
      summaryEnvironmentCatalog_.map(env => env.envId).join(','),
      message || '',
      shouldShowHistoryRefresh_(),
      getHistoryRefreshTitle_(),
    ].join('|');
    if (lastSummaryPlaceholderKey_ === placeholderKey && root.dataset.summaryState === 'placeholder') {
      updateHistoryActions_();
      return;
    }

    const {
      summaryDeckName,
      summaryMainCd,
      summaryRaceStyle,
    } = getSummaryDeckMeta_();
    root.innerHTML = `
      <div class="match-summary-grid"${summaryRaceStyle}>
        ${renderSummaryDeckSwitchHtml_(summaryDeckName, summaryMainCd)}
        ${renderSummaryDeckActionsHtml_()}
        <div class="match-summary-info">
          <div class="match-summary-stat">
            <span>試合数</span>
            <strong>--</strong>
          </div>
          <div class="match-summary-result">
            <span class="match-summary-range-label">${summaryRecentOnly_ ? `直近${MATCH_SUMMARY_RECENT_LIMIT_}戦` : '全期間'}</span>
            <strong>--勝--敗</strong>
            <span>（--%）</span>
          </div>
        </div>
      </div>
      <div class="match-summary-chart-panels">
        <div class="match-summary-chart-panel is-active">
          <div class="match-summary-chart-card is-empty">
            ${renderSummaryHeadingHtml_()}
            <div class="match-summary-bar-empty">${escapeHtml_(message || '戦績を読み込み中...')}</div>
          </div>
        </div>
      </div>
    `;
    placeOpponentStats_();
    root.dataset.summaryState = 'placeholder';
    lastSummaryPlaceholderKey_ = placeholderKey;
  }

  function renderEmptyHistory_(message) {
    const body = document.getElementById('matchHistoryBody');
    renderSummaryPlaceholder_(message || '戦績はまだありません。');
    if (body) body.innerHTML = '';
  }

  function ensureHistoryActions_() {
  }

  function updateHistoryActions_() {
    const button = document.getElementById('matchHistoryRefresh');
    if (!button) {
      updateSummaryImageAction_();
      return;
    }

    const enabled = shouldShowHistoryRefresh_();
    button.hidden = false;
    button.disabled = !enabled;
    button.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    button.classList.toggle('is-loading', matchesLoading_);
    button.title = getHistoryRefreshTitle_();
    button.setAttribute('aria-label', getHistoryRefreshTitle_());
    updateSummaryImageAction_();
  }

  function shouldShowHistoryRefresh_() {
    if (!isLoggedIn_() || matchesLoading_) return false;
    return matchesDirty_ || !matchesLoaded_;
  }

  function getHistoryRefreshTitle_() {
    if (matchesLoading_) return '戦績を読み込み中です。';
    if (!isLoggedIn_()) return 'ログイン後に戦績を取得できます。';
    if (!shouldShowHistoryRefresh_()) return '最新の戦績を表示しています。';
    return matchesDirty_ && matchesLoaded_
      ? '未反映の戦績がある可能性があります。更新してください。'
      : '戦績を取得します。';
  }

  function getMatchImageUnavailableTitle_() {
    if (typeof html2canvas !== 'function') return '画像生成機能を読み込めませんでした。ページを再読み込みしてください。';
    if (typeof window.buildShareNodeForPreview !== 'function') return 'デッキ画像生成機能を読み込めませんでした。ページを再読み込みしてください。';
    if (!isLoggedIn_()) return 'ログイン後に画像保存できます。';
    if (matchesLoading_) return '戦績を読み込み中です。';
    if (!matchesLoaded_) return '先に戦績を取得してください。';
    if (activeScope_ !== 'deck') return 'デッキ別戦績に切り替えると画像保存できます。';
    if (!getActiveDeck_()) return '画像保存するデッキを選択してください。';
    if (!getVisibleMatches_().length) return '画像保存できる戦績がありません。';
    return '';
  }

  function updateSummaryImageAction_() {
    const buttons = document.querySelectorAll('.match-summary-image-save');
    const disabledReason = getMatchImageUnavailableTitle_();
    const enabled = !disabledReason;
    buttons.forEach(button => {
      button.setAttribute('aria-disabled', enabled ? 'false' : 'true');
      button.title = enabled ? 'デッキリストと戦績を画像保存します。' : disabledReason;
      button.setAttribute('aria-label', button.title);
    });
  }

  function renderSummaryDeckActionsHtml_() {
    const reason = getMatchImageUnavailableTitle_();
    const title = reason || 'デッキリストと戦績を画像保存します。';
    return `
      <div class="match-summary-deck-actions">
        ${activeScope_ === 'deck' && getActiveDeck_() ? `
          <button type="button" class="match-summary-tool-button match-summary-deck-list" data-match-summary-deck-peek-index="${activeDeckIndex_}" title="選択中のデッキリストを表示" aria-label="選択中のデッキリストを表示">
            <img src="img/icons/deckicon.webp" alt="" width="18" height="18">
          </button>` : ''}

        <button type="button" class="match-summary-tool-button match-summary-image-save" title="${escapeHtml_(title)}" aria-label="${escapeHtml_(title)}" aria-disabled="${Boolean(reason)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 16v4h14v-4M12 3v12m-4-4 4 4 4-4"/></svg><span>画像保存</span>
        </button>
      </div>
    `;
  }

  function renderSummaryHeadingHtml_(canCollapse = false) {
    const filtered = Boolean(summaryDateFilterFrom_ || summaryDateFilterTo_ || summaryEnvironmentFilterId_ || summaryTournamentFilterName_);
    const ready = shouldShowHistoryRefresh_();
    const title = getHistoryRefreshTitle_();
    return `
      <div class="match-opponent-stats-heading">
        <h3 class="match-opponent-stats-title" id="matchOpponentStatsTitle">
          <span class="${canCollapse ? 'match-opponent-stats-title-static' : ''}">グラフ</span>
          ${canCollapse ? `<button type="button" class="match-opponent-stats-toggle" data-match-opponents-toggle aria-controls="matchOpponentStatsContent" aria-expanded="${summaryOpponentsOpen_}" aria-label="対面別戦績のグラフ">
            <span>グラフ</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>
          </button>` : ''}
        </h3>
        <div class="match-opponent-stats-actions">
          <div class="match-summary-range" role="group" aria-label="集計する試合数">
            <button type="button" data-match-summary-range="all" aria-pressed="${!summaryRecentOnly_}">全期間</button>
            <button type="button" data-match-summary-range="recent" aria-pressed="${summaryRecentOnly_}">直近${MATCH_SUMMARY_RECENT_LIMIT_}戦</button>
          </div>
          <button type="button" class="match-summary-tool-button match-summary-filter-open${filtered ? ' is-active' : ''}" data-match-summary-filter-open aria-haspopup="dialog" aria-label="フィルター${filtered ? '（適用中）' : ''}" title="フィルター"><svg class="match-summary-filter-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 5h16l-6 7v5l-4 2v-7Z"/></svg><span class="match-summary-filter-text">フィルター</span></button>
          <button type="button" class="match-summary-tool-button match-summary-reload${matchesLoading_ ? ' is-loading' : ''}" id="matchHistoryRefresh" title="${escapeHtml_(title)}" aria-label="${escapeHtml_(title)}" aria-disabled="${!ready}"${ready ? '' : ' disabled'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 5v5h-5m4.7 0A8 8 0 1 0 20 15"/></svg></button>
        </div>
      </div>
      ${filtered ? `<p class="match-summary-filter-status">${escapeHtml_(getSummaryDateFilterLabel_())}${summaryTournamentFilterName_ ? ` ／ ${escapeHtml_(getSummaryTournamentFilterLabel_())}` : ''}</p>` : ''}
    `;
  }

  // 入力中の値はモーダル内に保持し、「適用」で期間と大会をまとめて反映する。
  function openSummaryFilterDialog_() {
    let dialog = document.getElementById('matchSummaryFilterDialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'matchSummaryFilterDialog';
      dialog.className = 'match-summary-filter-dialog';
      dialog.setAttribute('aria-labelledby', 'matchSummaryFilterTitle');
      document.body.append(dialog);
      dialog.addEventListener('close', () => {
        document.querySelector('[data-match-summary-filter-open]')?.focus({ preventScroll: true });
      });
    }
    if (dialog.open) return;
    const tournamentOptions = getSummaryTournamentOptions_().map(name => {
      const active = normalizeTournamentText_(name) === normalizeTournamentText_(summaryTournamentFilterName_);
      return `<option value="${escapeHtml_(name)}"${active ? ' selected' : ''}>${escapeHtml_(name)}</option>`;
    }).join('');
    dialog.innerHTML = `
      <form class="match-summary-filter-form">
        <header class="match-summary-filter-head">
          <h2 id="matchSummaryFilterTitle">戦績フィルター</h2>
          <button type="button" class="match-summary-deck-modal-close" data-match-filter-close aria-label="閉じる">×</button>
        </header>
        <div class="match-summary-filter-body">
          <fieldset>
            <legend>期間</legend>
            <div class="match-summary-date-fields">
              <label><span>開始日</span><input name="from" type="date" value="${escapeHtml_(summaryDateFilterFrom_)}"></label>
              <label><span>終了日</span><input name="to" type="date" value="${escapeHtml_(summaryDateFilterTo_)}"></label>
            </div>
            <div data-match-filter-environment>${renderSummaryEnvironmentSelectHtml_(summaryEnvironmentFilterId_)}</div>
          </fieldset>
          <fieldset>
            <legend>大会戦績</legend>
            <label><span class="sr-only">大会名</span><select name="tournament"><option value="">指定なし</option>${tournamentOptions}</select></label>
          </fieldset>
        </div>
        <footer class="match-summary-filter-footer">
          <button type="button" class="match-summary-tool-button" data-match-filter-clear>すべて解除</button>
          <button type="submit" class="match-summary-tool-button is-primary">適用</button>
        </footer>
      </form>
    `;
    const form = dialog.querySelector('form');
    const updateEnvironment = selected => {
      const host = form.querySelector('[data-match-filter-environment]');
      host.innerHTML = renderSummaryEnvironmentSelectHtml_(selected);
      if (selected) {
        form.elements.from.value = '';
        form.elements.to.value = '';
      }
    };
    form.addEventListener('change', event => {
      if (event.target.matches('[data-match-summary-environment-select]')) {
        updateEnvironment(event.target.value);
        form.querySelector('[data-match-summary-environment-select]')?.focus({ preventScroll: true });
      } else if (event.target.matches('input[type="date"]') && form.querySelector('[data-match-summary-environment-select]')?.value) {
        updateEnvironment('');
      }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      let from = form.elements.from.value;
      let to = form.elements.to.value;
      if (from && to && from > to) [from, to] = [to, from];
      summaryEnvironmentFilterId_ = form.querySelector('[data-match-summary-environment-select]')?.value || '';
      summaryDateFilterFrom_ = summaryEnvironmentFilterId_ ? '' : from;
      summaryDateFilterTo_ = summaryEnvironmentFilterId_ ? '' : to;
      summaryTournamentFilterName_ = form.elements.tournament.value;
      summaryChartExpanded_ = false;
      dialog.close();
      renderCurrentMatches_();
    });
    form.querySelector('[data-match-filter-close]').addEventListener('click', () => dialog.close());
    form.querySelector('[data-match-filter-clear]').addEventListener('click', () => {
      summaryDateFilterFrom_ = '';
      summaryDateFilterTo_ = '';
      summaryEnvironmentFilterId_ = '';
      summaryTournamentFilterName_ = '';
      summaryChartExpanded_ = false;
      dialog.close();
      renderCurrentMatches_();
    });
    dialog.showModal();
  }

  async function waitMatchImageAssets_(root) {
    const images = Array.from(root.querySelectorAll('img'));
    await Promise.all(images.map(img => {
      if (img.complete && img.naturalWidth) return Promise.resolve();
      return new Promise(resolve => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }));
  }

  function getMatchExportOpponentItems_(summary) {
    return Object.entries(summary?.byOpponent || {}).map(([name, item]) => {
      const total = Number(item?.total || 0);
      const wins = Number(item?.wins || 0);
      const losses = Number(item?.losses || 0);
      const winRate = total ? wins / total : 0;
      return { name, total, wins, losses, winRate };
    })
      .filter(item => item.total > 0)
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ja'));
  }

  // 画像に載せる対面は、履歴の絞り込みとは別に選べる。
  function openMatchExportDialog_(trigger) {
    if (getMatchImageUnavailableTitle_() || window.__isExportingMatchImg) return;
    if (isSummaryTournamentFilterActive_()) {
      exportMatchSummaryImage_([]);
      return;
    }
    let dialog = document.getElementById('matchExportDialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'matchExportDialog';
      dialog.className = 'match-summary-filter-dialog match-export-dialog';
      dialog.setAttribute('aria-labelledby', 'matchExportDialogTitle');
      document.body.append(dialog);
    }
    if (dialog.open) return;
    const deck = getActiveDeck_();
    const summary = buildSummaryFromMatches_(getVisibleMatches_());
    const items = getMatchExportOpponentItems_(summary);
    dialog.innerHTML = `
      <form class="match-summary-filter-form">
        <header class="match-summary-filter-head">
          <h2 id="matchExportDialogTitle">画像に載せる対面を選ぶ</h2>
          <button type="button" class="match-summary-deck-modal-close" data-match-export-close aria-label="閉じる">×</button>
        </header>
        <div class="match-export-dialog-body">
          <figure class="match-export-preview">
            <figcaption>画像プレビュー</figcaption>
            <div class="match-export-preview-stage" data-match-export-preview>
              <p role="status">プレビューを読み込み中…</p>
            </div>
          </figure>
          <div class="match-summary-filter-body match-export-choices">
            <div class="match-export-choices-info">
            <p>最大${MATCH_IMAGE_OPPONENT_SELECTION_MAX_}件。0件なら対面欄なし。</p>
            <button type="button" data-match-export-clear>全解除</button>
          </div>
          <div class="match-export-choice-list">
            ${items.map((item, index) => `
              <label class="match-export-choice"${getOpponentRaceStyle_(getOpponentRaceByDeck_(item.name))}>
                <input type="checkbox" name="opponent" value="${escapeHtml_(item.name)}"${index < 3 ? ' checked' : ''}>
                <span class="match-export-choice-name">${escapeHtml_(item.name)}</span>
                <span class="match-export-choice-stats">${item.total}戦 <strong>${Math.round(item.winRate * 1000) / 10}%</strong></span>
              </label>`).join('')}
            </div>
          </div>
        </div>
        <footer class="match-summary-filter-footer match-export-footer">
          <output data-match-export-count aria-live="polite"></output>
          <button type="submit" class="match-summary-tool-button is-primary">画像を生成</button>
        </footer>
      </form>`;
    const form = dialog.querySelector('form');
    const choices = Array.from(form.querySelectorAll('input[name="opponent"]'));
    const clear = form.querySelector('[data-match-export-clear]');
    const stage = form.querySelector('[data-match-export-preview]');
    const choicePanel = form.querySelector('.match-export-choices');
    let preview = null;
    let resizeObserver = null;
    function getSelectedNames() {
      return choices.filter(input => input.checked).map(input => input.value);
    }
    function getSelectedRows() {
      const names = new Set(getSelectedNames());
      return items.filter(item => names.has(item.name));
    }
    function updateSelection() {
      const count = getSelectedNames().length;
      choices.forEach(input => { input.disabled = !input.checked && count >= MATCH_IMAGE_OPPONENT_SELECTION_MAX_; });
      clear.disabled = count === 0;
      form.querySelector('[data-match-export-count]').textContent = `${count} / ${MATCH_IMAGE_OPPONENT_SELECTION_MAX_}件`;
      preview?.querySelector('.match-export-panel')?.replaceWith(buildMatchExportPanel_(summary, getSelectedRows()));
    }
    form.addEventListener('change', updateSelection);
    clear.addEventListener('click', () => {
      choices.forEach(input => { input.checked = false; });
      updateSelection();
      (choices[0] || form.querySelector('[type="submit"]')).focus();
    });
    form.querySelector('[data-match-export-close]').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', event => {
      event.preventDefault();
      const selected = getSelectedNames();
      dialog.close();
      exportMatchSummaryImage_(selected);
    });
    updateSelection();
    if (trigger && document.activeElement !== trigger) trigger.focus({ preventScroll: true });
    dialog.showModal();

    // 画像化と同じレイアウトを使い、チェック変更時は右の戦績欄だけ差し替える。
    function disposePreview() {
      if (dialog.open && stage.isConnected) return;
      dialog.removeEventListener('close', disposePreview);
      resizeObserver?.disconnect();
      preview?.remove();
    }
    dialog.addEventListener('close', disposePreview);
    buildMatchExportNode_(deck, summary, getSelectedRows()).then(node => {
      if (!dialog.open || !stage.isConnected) return;
      preview = node;
      const width = Number.parseFloat(node.style.width);
      const height = Number.parseFloat(node.style.height);
      stage.style.setProperty('--match-export-preview-ratio', width + ' / ' + height);
      Object.assign(node.style, { position: 'absolute', left: '50%', top: '50%', transformOrigin: 'center' });
      node.setAttribute('aria-hidden', 'true');
      stage.replaceChildren(node);
      updateSelection();
      const fit = () => {
        // 縦並びでは一覧のスクロールバーを除いた幅に画像の両端を揃える。
        const gutter = choicePanel.offsetWidth - choicePanel.clientWidth;
        form.style.setProperty('--match-export-list-gutter', gutter + 'px');
        const scale = Math.min(stage.clientWidth / width, stage.clientHeight / height);
        node.style.transform = `translate(-50%, -50%) scale(${scale})`;
      };
      resizeObserver = new ResizeObserver(fit);
      resizeObserver.observe(stage);
      resizeObserver.observe(choicePanel);
      fit();
    }).catch(() => {
      if (!dialog.open || !stage.isConnected) return;
      resizeObserver?.disconnect();
      preview = null;
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'プレビューを表示できませんでした。画像生成はお試しいただけます。';
      stage.replaceChildren(message);
    });
  }

  function getMatchExportRaceBarColor_(race) {
    const colorMap = {
      'ドラゴン': 'rgba(226, 69, 69, .72)',
      'アンドロイド': 'rgba(45, 190, 192, .72)',
      'エレメンタル': 'rgba(42, 183, 106, .72)',
      'ルミナス': 'rgba(232, 200, 43, .78)',
      'シェイド': 'rgba(139, 100, 184, .72)',
      'イノセント': 'rgba(154, 160, 166, .76)',
      '旧神': 'rgba(226, 69, 69, .58)',
    };
    return colorMap[String(race || '').trim()] || 'rgba(100, 116, 139, .72)';
  }

  function getMatchExportPeriodText_() {
    const recent = summaryRecentOnly_ ? `直近${MATCH_SUMMARY_RECENT_LIMIT_}戦` : '';
    const environment = getSummaryEnvironmentById_(summaryEnvironmentFilterId_);
    let period = environment?.label || '';
    if (!period && (summaryDateFilterFrom_ || summaryDateFilterTo_)) {
      const from = summaryDateFilterFrom_ ? formatDateFilterLabel_(summaryDateFilterFrom_) : '指定なし';
      const to = summaryDateFilterTo_ ? formatDateFilterLabel_(summaryDateFilterTo_) : '指定なし';
      period = `${from}~${to}`;
    }
    return [recent, period].filter(Boolean).join(' ／ ');
  }

  function renderMatchExportTournamentRowsHtml_() {
    const rows = getTournamentMatchRows_(getVisibleMatches_());
    return rows.map(row => `
      <div style="font-size:34px;font-weight:900;line-height:1.3;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        ${escapeHtml_(row.round || '-')} ${escapeHtml_(row.result)} 対 ${escapeHtml_(row.opponentDeck || '未入力')} <span style="color:#475569;">（${escapeHtml_(row.score)}）</span>
      </div>
    `).join('') || '<div style="color:#64748b;font-size:38px;font-weight:800;">大会戦績がありません</div>';
  }

  function renderMatchExportTournamentCardRowsHtml_() {
    const rows = getTournamentMatchRows_(getVisibleMatches_());
    return rows.map(row => {
      const isWin = row.result === '○';
      const race = getOpponentRaceByDeck_(row.opponentDeck);
      const raceColor = getMatchExportRaceBarColor_(race);
      const resultColor = isWin ? '#dc2626' : '#2563eb';
      const resultBg = isWin ? 'rgba(254,226,226,.94)' : 'rgba(219,234,254,.94)';
      return `
        <div style="display:grid;grid-template-columns:96px 66px minmax(0,1fr) 130px;align-items:center;gap:16px;padding:18px 20px;border:2px solid rgba(15,23,42,.10);border-left:16px solid ${raceColor};border-radius:18px;background:#fff;box-shadow:0 10px 22px rgba(15,23,42,.08);">
          <div style="display:flex;align-items:center;justify-content:center;height:58px;border-radius:14px;background:#f1f5f9;color:#334155;font-size:34px;font-weight:900;white-space:nowrap;">${escapeHtml_(row.round || '-')}</div>
          <div style="display:flex;align-items:center;justify-content:center;width:58px;height:58px;border-radius:999px;background:${resultBg};color:${resultColor};font-size:40px;font-weight:900;">${escapeHtml_(row.result)}</div>
          <div style="min-width:0;">
            <div style="font-size:42px;font-weight:900;line-height:1.18;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">対 ${escapeHtml_(row.opponentDeck || '未入力')}</div>
          </div>
          <div style="display:flex;align-items:center;justify-content:center;height:54px;border-radius:999px;background:#f8fafc;border:1px solid rgba(15,23,42,.10);color:#334155;font-size:38px;font-weight:900;font-variant-numeric:tabular-nums;">${escapeHtml_(row.score)}</div>
        </div>
      `;
    }).join('') || '<div style="color:#64748b;font-size:38px;font-weight:800;">大会戦績がありません</div>';
  }

  function buildMatchExportPanel_(summary, opponentRows) {
    const panel = document.createElement('aside');
    panel.className = 'match-export-panel';
    Object.assign(panel.style, {
      boxSizing: 'border-box',
      height: '100%',
      display: 'grid',
      gridTemplateRows: 'auto 1fr',
      gap: '24px',
      padding: '42px',
      border: '1px solid rgba(15,23,42,0.10)',
      borderLeft: '3px solid rgba(15,23,42,0.22)',
      borderRadius: '16px',
      background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
      boxShadow: '0 14px 34px rgba(2,6,23,0.10)',
      color: '#0f172a',
      fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Noto Sans JP, sans-serif',
    });

    const total = Number(summary?.total || 0);
    const wins = Number(summary?.wins || 0);
    const losses = Number(summary?.losses || 0);
    const rate = Math.round(Number(summary?.winRate || 0) * 1000) / 10;
    const rateText = `${Number.isFinite(rate) ? rate : 0}%`;
    const createdText = formatDateFilterLabel_(getTodayDateValue_());
    const periodText = getMatchExportPeriodText_();
    const placementText = isSummaryTournamentFilterActive_() ? getTournamentPlacementLabel_(getVisibleMatches_()) : '';

    const rateBlock = document.createElement('div');
    rateBlock.innerHTML = `
      <div style="margin-bottom:14px;color:#0f172a;font-size:48px;font-weight:900;line-height:1.1;letter-spacing:0;">
        モスロギア戦績
      </div>
      <div style="margin-bottom:22px;color:#475569;font-size:30px;font-weight:900;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        作成日：${escapeHtml_(createdText)}${periodText ? `（${escapeHtml_(periodText)}）` : ''}
      </div>
      <div style="font-size:34px;font-weight:800;color:#475569;">勝率</div>
      <div style="font-size:132px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums;">${escapeHtml_(rateText)}</div>
      <div style="margin-top:14px;font-size:42px;font-weight:800;color:#334155;">${total}戦 / ${wins}勝${losses}敗</div>
    `;
    if (placementText) {
      rateBlock.style.position = 'relative';
      rateBlock.style.paddingRight = '220px';
      const placement = document.createElement('div');
      Object.assign(placement.style, {
        position: 'absolute',
        right: '0',
        top: '174px',
        width: '190px',
        boxSizing: 'border-box',
        padding: '16px 18px',
        border: '2px solid rgba(15,23,42,.10)',
        borderRadius: '18px',
        background: '#f8fafc',
        boxShadow: '0 8px 18px rgba(15,23,42,.06)',
      });
      placement.innerHTML = `
        <div style="color:#64748b;font-size:24px;font-weight:900;line-height:1.1;">最高到達</div>
        <div style="margin-top:6px;color:#0f172a;font-size:40px;font-weight:900;line-height:1.05;white-space:nowrap;">${escapeHtml_(placementText)}</div>
      `;
      rateBlock.append(placement);
    }

    const ranking = document.createElement('div');
    if (isSummaryTournamentFilterActive_()) {
      ranking.innerHTML = `
        <div style="font-size:48px;font-weight:900;margin-bottom:24px;">大会一覧</div>
        <div style="display:grid;gap:22px;">
          ${renderMatchExportTournamentCardRowsHtml_()}
        </div>
      `;
    } else if (opponentRows.length) {
      const rows = opponentRows.map(item => {
        const pct = Math.round(item.winRate * 1000) / 10;
        const bar = Math.max(0, Math.min(100, pct));
        const color = getMatchExportRaceBarColor_(getOpponentRaceByDeck_(item.name));
        return `
          <div style="display:grid;grid-template-columns:minmax(0,1fr) 108px;gap:14px;align-items:center;">
            <div style="min-width:0;">
              <div style="display:flex;justify-content:space-between;gap:14px;align-items:baseline;">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:42px;font-weight:900;">対 ${escapeHtml_(item.name)}</span>
                <span style="flex:0 0 auto;color:#64748b;font-size:34px;font-weight:800;">${item.wins}勝${item.losses}敗</span>
              </div>
              <div style="height:50px;margin-top:12px;border-radius:999px;background:#e5e7eb;overflow:hidden;">
                <span style="display:block;width:${bar}%;height:100%;border-radius:999px;background:${color};"></span>
              </div>
            </div>
            <span style="text-align:right;font-size:46px;font-weight:900;font-variant-numeric:tabular-nums;">${Number.isFinite(pct) ? pct : 0}%</span>
          </div>
        `;
      }).join('');
      ranking.innerHTML = `
        <div style="font-size:48px;font-weight:900;margin-bottom:24px;">対面勝率</div>
        <div style="display:grid;gap:30px;">
          ${rows}
        </div>
      `;
    }

    panel.append(rateBlock);
    if (ranking.hasChildNodes()) panel.append(ranking);
    return panel;
  }

  async function buildMatchExportNode_(deck, summary, opponentRows) {
    if (typeof window.ensureCardMapLoaded === 'function') {
      await window.ensureCardMapLoaded();
    }

    const deckData = window.buildDeckSummaryDataForPreview({
      deck: deck.cardCounts || {},
      deckName: String(deck.name || '').trim() || 'デッキ',
      representativeCd: deck.m || getDeckMainCd_(deck),
      mainRace: getDeckRace_(deck),
      showCredit: false,
      brandUrl: 'https://mosurogia.github.io/mesorogia-cards/match-results.html',
    });
    const deckSpec = window.getCanvasSpecForPreview('3:4', deckData.uniqueList?.length || 0);
    deckSpec.brandUrl = 'https://mosurogia.github.io/mesorogia-cards/match-results.html';
    deckSpec.showCredit = false;

    const deckNode = await window.buildShareNodeForPreview(deckData, deckSpec);
    deckNode.lastElementChild?.remove();
    const bodyHeight = deckSpec.height - deckSpec.footerH - 6;
    Object.assign(deckNode.style, {
      position: 'relative',
      left: 'auto',
      top: 'auto',
      width: '100%',
      height: `${bodyHeight}px`,
      gridTemplateRows: `${deckSpec.headerH}px auto`,
    });

    const root = document.createElement('div');
    root.className = 'match-export-root';
    const rightWidth = Math.round(deckSpec.width * 40 / 60);
    const footerHeight = 84;
    const rootPadding = 24;
    const columnGap = 24;
    const rowGap = 6;
    Object.assign(root.style, {
      position: 'fixed',
      left: '-9999px',
      top: '0',
      width: `${deckSpec.width + rightWidth + columnGap + rootPadding * 2}px`,
      height: `${bodyHeight + footerHeight + rowGap + rootPadding * 2}px`,
      boxSizing: 'border-box',
      padding: `${rootPadding}px`,
      display: 'grid',
      gridTemplateRows: `minmax(0, 1fr) ${footerHeight}px`,
      gap: `${rowGap}px`,
      background: '#fff',
      color: '#0f172a',
      fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Noto Sans JP, sans-serif',
    });

    const body = document.createElement('div');
    Object.assign(body.style, {
      display: 'grid',
      gridTemplateColumns: '60fr 40fr',
      gap: `${columnGap}px`,
      minHeight: '0',
    });
    body.append(deckNode, buildMatchExportPanel_(summary, opponentRows));

    const footer = document.createElement('footer');
    Object.assign(footer.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: '20px',
      padding: '8px 14px',
      border: '1px solid rgba(15,23,42,0.10)',
      borderRadius: '12px',
      background: '#f8fafc',
      boxShadow: '0 14px 34px rgba(2,6,23,0.08)',
      color: '#475569',
      fontSize: '24px',
      fontWeight: '800',
    });
    const url = document.createElement('span');
    url.textContent = 'https://mosurogia.github.io/mesorogia-cards/';
    footer.append(url);

    root.append(body, footer);
    return root;
  }

  async function exportMatchSummaryImage_(opponentNames) {
    const disabledReason = getMatchImageUnavailableTitle_();
    if (disabledReason) {
      showMatchEntryToast_(disabledReason);
      return;
    }
    if (window.__isExportingMatchImg) return;

    const deck = getActiveDeck_();
    const matches = getVisibleMatches_();
    const summary = buildSummaryFromMatches_(matches);
    const selected = new Set(opponentNames);
    const opponentRows = getMatchExportOpponentItems_(summary).filter(item => selected.has(item.name));
    const fileName = `${sanitizeFileName_(deck?.name || 'deck')}-match-${formatCompactDate_()}.png`;
    const loader = window.__DeckImgLoading?.show?.('戦績画像生成中...');
    let node = null;

    window.__isExportingMatchImg = true;
    try {
      node = await buildMatchExportNode_(deck, summary, opponentRows);
      document.body.appendChild(node);
      await waitMatchImageAssets_(node);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const scale = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
      const canvas = await html2canvas(node, {
        scale,
        useCORS: true,
        backgroundColor: '#fff',
        scrollX: 0,
        scrollY: 0,
        width: node.scrollWidth,
        height: node.scrollHeight,
        windowWidth: document.documentElement.scrollWidth,
        windowHeight: document.documentElement.scrollHeight,
        allowTaint: false,
      });
      if (typeof window.showDeckImgPreviewModal === 'function') {
        window.showDeckImgPreviewModal(canvas, fileName);
      } else {
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = fileName;
        link.click();
      }
    } catch (error) {
      console.error('[match-results] 戦績画像生成に失敗しました:', error);
      alert('戦績画像の生成に失敗しました。ページを再読み込みしてからもう一度お試しください。');
    } finally {
      node?.remove();
      window.__isExportingMatchImg = false;
      window.__DeckImgLoading?.hide?.(loader);
    }
  }

  // 対戦数の多い対面から、試合数と勝敗を一緒に表示する。
  function renderMatchOpponentSummaryHtml_(summary) {
    const items = Object.entries(summary.byOpponent || {}).map(([name, item]) => ({
      name,
      total: Number(item.total || 0),
      wins: Number(item.wins || 0),
      losses: Number(item.losses || 0),
    })).filter(item => item.total > 0)
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ja'));
    const tournament = isSummaryTournamentFilterActive_();
    const hiddenCount = Math.max(0, items.length - 5);
    const rows = items.map(item => {
      const winShare = Math.round(item.wins / item.total * 1000) / 10;
      const loseShare = Math.round(item.losses / item.total * 1000) / 10;
      const race = getOpponentRaceByDeck_(item.name);
      const raceStyle = getOpponentRaceStyle_(race);
      const opponentFilterTitle = race && race !== 'その他' ? `この対面で履歴を絞り込む（${race}）` : 'この対面で履歴を絞り込む';
      return `
        <div class="match-opponent-stat-row" role="listitem">
          <div class="match-opponent-stat-heading"${raceStyle}>
            <button type="button" class="match-opponent-stat-select" data-match-history-opponent="${escapeHtml_(item.name)}"
              aria-controls="matchHistoryBody" aria-pressed="${summaryOpponentHistoryFilter_ === item.name}" title="${escapeHtml_(opponentFilterTitle)}">
              <span class="match-opponent-stat-name">
                <svg class="match-opponent-stat-search" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" focusable="false">
                  <circle cx="10.5" cy="10.5" r="5.5"></circle><path d="m15 15 4.5 4.5"></path>
                </svg>
                <span>${escapeHtml_(item.name)}</span>
              </span>
              <span class="match-opponent-stat-values">
                <span>${item.total}戦</span>
                <span><b class="match-opponent-stat-win">${item.wins}勝</b><b class="match-opponent-stat-lose">${item.losses}敗</b></span>
                <strong class="match-opponent-stat-rate" aria-label="勝率 ${winShare}%">${winShare}%</strong>
              </span>
            </button>
          </div>
          <div class="match-opponent-stat-track" aria-hidden="true">
            <span class="match-opponent-stat-fill is-win" style="width:${winShare}%"></span>
            <span class="match-opponent-stat-fill is-lose" style="width:${loseShare}%"></span>
          </div>
        </div>
      `;
    });
    const moreLabel = `その他${hiddenCount}種類を見る ▼`;
    return `
      <section class="match-summary-chart-card match-opponent-stats" aria-labelledby="matchOpponentStatsTitle">
        ${renderSummaryHeadingHtml_(true)}
        <div class="match-opponent-stats-content" id="matchOpponentStatsContent" data-open="${summaryOpponentsOpen_}">
          ${rows.length ? `<div class="match-summary-bar-list" role="list">${rows.slice(0, 5).join('')}</div>` : '<div class="match-summary-bar-empty">対面データがありません。</div>'}
          ${hiddenCount ? `
            <button type="button" class="match-summary-bar-more-button" data-match-summary-chart-more aria-controls="matchOpponentExtraRows" aria-expanded="${summaryChartExpanded_}"${summaryChartExpanded_ ? ' hidden' : ''}>
              ${moreLabel}
            </button>
            <div class="match-summary-bar-list" id="matchOpponentExtraRows" role="list"${summaryChartExpanded_ ? '' : ' hidden'}>${rows.slice(5).join('')}</div>
            <button type="button" class="match-summary-bar-more-button" data-match-summary-chart-less aria-controls="matchOpponentExtraRows"${summaryChartExpanded_ ? '' : ' hidden'}>その他を閉じる ▲</button>` : ''}
          ${tournament ? `<details class="match-opponent-stats-tournament"><summary>大会の試合一覧</summary>${renderSummaryTournamentListHtml_(getVisibleMatches_())}</details>` : ''}
        </div>
      </section>
    `;
  }

  // 追加の対面は上位5件の下に展開し、閉じる操作は追加一覧の末尾に置く。
  function setExtraOpponentsOpen_(open, moveFocus = false) {
    summaryChartExpanded_ = open;
    const more = document.querySelector('[data-match-summary-chart-more]');
    const less = document.querySelector('[data-match-summary-chart-less]');
    const rows = document.getElementById('matchOpponentExtraRows');
    if (!more || !less || !rows) return;
    more.setAttribute('aria-expanded', String(open));
    more.hidden = open;
    less.hidden = !open;
    rows.hidden = !open;
    if (!moveFocus) return;
    if (open) {
      rows.querySelector('[data-match-history-opponent]')?.focus({ preventScroll: true });
    } else {
      more.focus({ preventScroll: true });
      const rect = more.getBoundingClientRect();
      const sticky = document.querySelector('#matchSummary .match-summary-grid');
      const top = sticky && getComputedStyle(sticky).position === 'sticky' ? Math.max(0, sticky.getBoundingClientRect().bottom) : 0;
      if (rect.top < top || rect.bottom > window.innerHeight) more.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }

  function renderSummary_(summaryRes) {
    const root = document.getElementById('matchSummary');
    if (!root) return;
    if (!summaryRes?.ok) {
      renderSummaryPlaceholder_('戦績を読み込めませんでした。');
      return;
    }
    lastSummaryPlaceholderKey_ = '';
    delete root.dataset.summaryState;

    const wins = Number(summaryRes.wins || 0);
    const losses = Number(summaryRes.losses || 0);
    const total = Number(summaryRes.total || 0);
    const rate = Math.round((Number(summaryRes.winRate || 0) * 1000)) / 10;
    const {
      summaryDeckName,
      summaryMainCd,
      summaryRaceStyle,
    } = getSummaryDeckMeta_();
    root.innerHTML = `
      <div class="match-summary-grid"${summaryRaceStyle}>
        ${renderSummaryDeckSwitchHtml_(summaryDeckName, summaryMainCd)}
        ${renderSummaryDeckActionsHtml_()}
        <div class="match-summary-info">
          <div class="match-summary-stat">
            <span>試合数</span>
            <strong>${total}</strong>
          </div>
          <div class="match-summary-result">
            <span class="match-summary-range-label">${summaryRecentOnly_ ? `直近${MATCH_SUMMARY_RECENT_LIMIT_}戦` : '全期間'}</span>
            <strong>${wins}勝${losses}敗</strong>
            <span>（${Number.isFinite(rate) ? rate : 0}%）</span>
          </div>
        </div>
      </div>
      <div class="match-summary-chart-panels">
        ${renderMatchOpponentSummaryHtml_(summaryRes)}
      </div>
    `;
    placeOpponentStats_();
  }

  function getFullTournament_(matchOrTournament) {
    let data = matchOrTournament?.tournament || matchOrTournament?.tournamentInfo ||
      matchOrTournament?.tournamentJson || matchOrTournament?.tournamentJSON || matchOrTournament;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch (_) {
        data = null;
      }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

    const names = (Array.isArray(data.names) ? data.names : [data.name])
      .map(name => String(name || '').trim())
      .filter(Boolean);
    const rounds = (Array.isArray(data.rounds) ? data.rounds : [data.round])
      .map(round => String(round || '').trim())
      .filter(Boolean);
    const opponent = String(data.opponent || '').trim();
    const format = String(data.format || '').trim().toUpperCase() === 'BO3' ? 'BO3' : 'BO1';
    const games = (Array.isArray(data.games) ? data.games : [])
      .map(item => {
        const game = Number(item?.game || 0) || 0;
        const result = String(item?.result || '').trim().toLowerCase();
        if (game < 1 || game > 3 || !['win', 'lose'].includes(result)) return null;
        return {
          game,
          label: String(item?.label || TOURNAMENT_GAME_LABELS_[game - 1] || `${game}試合目`).trim(),
          result,
        };
      })
      .filter(Boolean);

    if (!names.length && !rounds.length && !opponent && !games.length) return null;
    return { names, rounds, opponent, format, games };
  }

  function renderTournamentNameChipsHtml_(names) {
    return (Array.isArray(names) ? names : [])
      .map(name => String(name || '').trim())
      .filter(Boolean)
      .map(name => `
        <button type="button" class="match-tournament-name-chip" data-tournament-name-value="${escapeHtml_(name)}">
          <span class="match-tournament-name-label">${escapeHtml_(name)}</span>
          <span class="match-tournament-name-remove" aria-hidden="true">×</span>
        </button>
      `).join('');
  }

  function getStoredTournamentNames_() {
    try {
      const raw = localStorage.getItem(TOURNAMENT_NAME_HISTORY_KEY_);
      const list = JSON.parse(raw || '[]');
      if (!Array.isArray(list)) return [];
      return Array.from(new Set(list
        .map(name => String(name || '').trim())
        .filter(Boolean)))
        .slice(0, TOURNAMENT_NAME_HISTORY_MAX_);
    } catch (_) {
      return [];
    }
  }

  function rememberTournamentNames_(names) {
    const nextNames = (Array.isArray(names) ? names : [names])
      .map(name => String(name || '').trim())
      .filter(Boolean);
    if (!nextNames.length) return;

    const merged = [];
    nextNames.concat(getStoredTournamentNames_()).forEach(name => {
      if (!merged.includes(name)) merged.push(name);
    });
    try {
      localStorage.setItem(TOURNAMENT_NAME_HISTORY_KEY_, JSON.stringify(merged.slice(0, TOURNAMENT_NAME_HISTORY_MAX_)));
    } catch (_) {
      return;
    }
  }

  function renderTournamentNameHistoryHtml_(selectedNames) {
    const selected = new Set((Array.isArray(selectedNames) ? selectedNames : [])
      .map(name => String(name || '').trim())
      .filter(Boolean));
    return getStoredTournamentNames_()
      .filter(name => !selected.has(name))
      .slice(0, 12)
      .map(name => `
        <button type="button" class="match-tournament-history-chip" data-tournament-name-history-value="${escapeHtml_(name)}">
          <span>${escapeHtml_(name)}</span>
        </button>
      `).join('');
  }

  function renderTournamentNameHistory_(form) {
    const panel = getTournamentPanel_(form);
    const root = panel?.querySelector('[data-tournament-name-history]');
    if (!root) return;
    root.innerHTML = renderTournamentNameHistoryHtml_(getTournamentNames_(form));
  }

  function renderAllTournamentNameHistories_() {
    document.querySelectorAll('form').forEach(form => renderTournamentNameHistory_(form));
  }

  function renderTournamentGameFieldsHtml_(tournament) {
    const format = String(tournament?.format || 'BO1').toUpperCase() === 'BO3' ? 'bo3' : 'bo1';
    const count = format === 'bo3' ? 3 : 1;
    const selected = new Map((Array.isArray(tournament?.games) ? tournament.games : [])
      .map(item => [Number(item?.game || 0) || 0, String(item?.result || '').toLowerCase()]));

    return TOURNAMENT_GAME_LABELS_.slice(0, count).map((label, index) => {
      const gameNo = index + 1;
      const name = `tournamentGame${gameNo}`;
      const result = selected.get(gameNo) || '';
      return `
        <fieldset class="match-tournament-game">
          <legend>${escapeHtml_(label)}</legend>
          <div class="match-choice-buttons">
            <label class="match-choice-button">
              <input type="radio" name="${name}" value="win"${result === 'win' ? ' checked' : ''}>
              <span>勝ち</span>
            </label>
            <label class="match-choice-button">
              <input type="radio" name="${name}" value="lose"${result === 'lose' ? ' checked' : ''}>
              <span>負け</span>
            </label>
          </div>
        </fieldset>
      `;
    }).join('');
  }

  function renderTournamentPanelHtml_(tournament, { edit = false } = {}) {
    const data = getFullTournament_(tournament) || { names: [], rounds: [], games: [] };
    const segments = [
      ['予選', ['R1', 'R2', 'R3', 'R4', 'R5']],
      ['決勝トーナメント', ['TOP16', 'TOP8', '準々決勝', '準決勝', '決勝']],
    ];
    const knownRounds = [...segments.flatMap(([, rounds]) => rounds), 'その他'];
    const legacyRounds = data.rounds.length > 1 || data.rounds.some(round => !knownRounds.includes(round));
    const selected = legacyRounds ? '__legacy__' : data.rounds[0] || '';
    const option = value => `<option value="${escapeHtml_(value)}"${selected === value ? ' selected' : ''}>${escapeHtml_(value)}</option>`;
    return `
      <section class="match-tournament-entry match-history-edit-wide" data-match-tournament-panel hidden aria-label="大会情報">
        <div class="match-tournament-body">
          <div class="match-tournament-field">
            <div class="match-tournament-add">
              <input type="text" maxlength="40" placeholder="大会名を入力" aria-label="大会名" data-tournament-name-input>
              <button type="button" data-tournament-name-add>選択</button>
            </div>
            <div class="match-tournament-name-options">
              <div class="match-tournament-name-list" data-tournament-name-list aria-live="polite">${renderTournamentNameChipsHtml_(data.names)}</div>
              <div class="match-tournament-name-history" data-tournament-name-history>${renderTournamentNameHistoryHtml_(data.names)}</div>
            </div>
          </div>
          <div class="match-tournament-round-row">
            ${edit ? `<fieldset class="match-entry-mode match-entry-format" data-match-entry-format hidden>
              <legend class="sr-only">対戦形式</legend>
              <label class="match-choice-button"><input type="radio" name="tournamentFormat" value="bo1"${data.format !== 'BO3' ? ' checked' : ''}><span>BO1</span></label>
              <label class="match-choice-button"><input type="radio" name="tournamentFormat" value="bo3"${data.format === 'BO3' ? ' checked' : ''}><span>BO3</span></label>
            </fieldset>` : ''}
            <select name="tournamentRound" class="match-tournament-round-select" aria-label="ラウンド">
              <option value="">ラウンドを選択</option>
              ${legacyRounds ? `<option value="__legacy__" data-legacy-rounds="${escapeHtml_(JSON.stringify(data.rounds))}" selected>${escapeHtml_(data.rounds.join('・'))}（登録済み）</option>` : ''}
              ${segments.map(([label, rounds]) => `<optgroup label="${label}">${rounds.map(option).join('')}</optgroup>`).join('')}
              ${option('その他')}
            </select>
            <span class="match-tournament-entry-score" data-match-bo3-score aria-live="polite" hidden></span>
          </div>
          <div class="match-tournament-games" data-tournament-games hidden>${renderTournamentGameFieldsHtml_(data)}</div>
        </div>
      </section>
    `;
  }

  function renderTournamentSummaryHtml_(match) {
    const tournament = getFullTournament_(match);
    if (!tournament) return '';

    const names = tournament.names.join(' / ');
    const rounds = tournament.rounds.join(' / ');
    const games = tournament.games
      .sort((a, b) => a.game - b.game)
      .map(item => `${item.label || `${item.game}試合目`}：${resultLabel_(item.result)}`)
      .join('、');

    return `
      <div class="match-history-tournament">
        <div class="match-history-tournament-head">大会情報</div>
        <div class="match-history-tournament-lines">
          ${names ? `<span>大会名：${escapeHtml_(names)}</span>` : ''}
          ${rounds ? `<span>ラウンド：${escapeHtml_(rounds)}</span>` : ''}
          ${tournament.opponent ? `<span>対戦相手：${escapeHtml_(tournament.opponent)}</span>` : ''}
          ${tournament.format ? `<span>形式：${escapeHtml_(tournament.format)}</span>` : ''}
          ${games ? `<span>勝敗詳細：${escapeHtml_(games)}</span>` : ''}
        </div>
      </div>
    `;
  }

  function renderMatchEditForm_(item, matchId) {
    const result = String(item.result || '').toLowerCase();
    const priority = String(item.priority || '').toLowerCase();
    const opponent = item.opponentDeck || item.opponent || '';
    const memo = item.memo || '';
    const tournament = getFullTournament_(item);

    return `
      <form class="match-history-edit-form" data-match-edit-form="${escapeHtml_(matchId)}">
        <div class="match-history-edit-top match-history-edit-wide">
          <label class="match-history-edit-field match-history-edit-date">
            <span>対戦日</span>
            <input type="date" name="playedDate" value="${escapeHtml_(getMatchDateValue_(item))}" required>
          </label>

          <div class="match-entry-mode-row">
            <fieldset class="match-entry-mode">
              <legend class="sr-only">対戦モード</legend>
              <label class="match-choice-button"><input type="radio" name="entryMode" value="normal"${!tournament ? ' checked' : ''}><span>通常戦</span></label>
              <label class="match-choice-button"><input type="radio" name="entryMode" value="tournament"${tournament ? ' checked' : ''}><span>大会戦</span></label>
            </fieldset>
          </div>

          <input type="hidden" name="opponentDeck" value="${escapeHtml_(opponent)}" required>
          <button type="button" class="match-opponent-open match-edit-opponent-open"
            data-edit-opponent-open aria-haspopup="dialog" aria-controls="matchEditOpponentDialog">
            <span class="match-entry-field-label" data-edit-opponent-label>対戦デッキ：${escapeHtml_(opponent || '未選択')}</span>
          </button>
        </div>
        <dialog id="matchEditOpponentDialog" class="match-opponent-dialog" data-edit-opponent-dialog aria-labelledby="matchEditOpponentDialogTitle">
          <div class="match-opponent-dialog-head">
            <h2 id="matchEditOpponentDialogTitle">対戦デッキを選択</h2>
            <button type="button" class="match-opponent-tier-close" data-match-opponent-close aria-label="閉じる" autofocus>×</button>
          </div>
          <div class="match-opponent-dialog-body">
            <div class="match-opponent-picker" data-edit-opponent-picker></div>
          </div>
        </dialog>

        ${renderTournamentPanelHtml_(tournament, { edit: true })}

        <div class="match-entry-choice-row match-history-edit-wide" data-match-standard-choices>
          <fieldset class="match-entry-choice">
            <legend>勝敗</legend>
            <div class="match-choice-buttons">
              <label class="match-choice-button">
                <input type="radio" name="result" value="win" required${result === 'win' ? ' checked' : ''}>
                <span>勝ち</span>
              </label>
              <label class="match-choice-button">
                <input type="radio" name="result" value="lose" required${result === 'lose' ? ' checked' : ''}>
                <span>負け</span>
              </label>
            </div>
          </fieldset>

          <fieldset class="match-entry-choice">
            <legend>優先権（任意）</legend>
            <div class="match-choice-buttons">
              <label class="match-choice-button">
                <input type="radio" name="priority" value="self"${priority === 'self' ? ' checked' : ''}>
                <span>先攻</span>
              </label>
              <label class="match-choice-button">
                <input type="radio" name="priority" value="opponent"${priority === 'opponent' ? ' checked' : ''}>
                <span>後攻</span>
              </label>
            </div>
          </fieldset>
        </div>

        <div class="match-entry-notes match-history-edit-wide">
          <input type="text" class="match-tournament-opponent" name="tournamentOpponent" maxlength="40"
            aria-label="対戦相手（任意）" placeholder="対戦相手（任意）" value="${escapeHtml_(tournament?.opponent || '')}" hidden>
          <textarea class="match-entry-memo" name="memo" rows="1" maxlength="200"
            aria-label="試合メモ（任意）" placeholder="試合メモ（任意）">${escapeHtml_(memo)}</textarea>
        </div>

        <div class="match-history-edit-actions">
          <button type="button" class="btn ghost match-history-cancel" data-match-edit-cancel="${escapeHtml_(matchId)}">キャンセル</button>
          <button type="submit" class="btn primary match-history-save">保存</button>
        </div>
      </form>
    `;
  }

  function getMatchHistoryTime_(match) {
    // 対戦日時を優先し、旧データは日付や登録日時で補う。
    for (const raw of [match.playedAt, match.date, match.createdAt]) {
      const value = String(raw ?? '').trim();
      if (!value) continue;
      // 入力欄が保存するスラッシュ区切りも、端末のローカル日時として扱う。
      const local = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
      const dateTime = local
        ? `${local[1]}-${pad2_(local[2])}-${pad2_(local[3])}T${pad2_(local[4] || '0')}:${local[5] || '00'}:${local[6] || '00'}`
        : value;
      const time = Date.parse(dateTime);
      if (Number.isFinite(time)) return time;
    }
    return -Infinity;
  }

  // 左欄と履歴はともに対戦日時順。集計用の配列は変更しない。
  function sortMatchRowsByTime_(matches) {
    return matches
      .map(item => ({ item, time: getMatchHistoryTime_(item), id: getMatchId_(item) }))
      .sort((a, b) => {
        if (a.time !== b.time) return b.time - a.time;
        // 同時刻は更新日時ではなく記録IDで順序を固定する。
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
  }

  // 選択した対面は下の履歴だけに適用し、集計や画像保存には影響させない。
  function renderOpponentFilteredHistory_(matches) {
    const opponent = summaryOpponentHistoryFilter_;
    const filtered = opponent ? matches.filter(match => getSummaryOpponentKey_(match) === opponent) : matches;
    renderMatchRows_(filtered);
    if (!opponent) return;
    const notice = document.createElement('div');
    notice.className = 'match-history-opponent-filter';
    notice.innerHTML = `<span>対面：${escapeHtml_(opponent)}（${filtered.length}戦）</span><button type="button" data-match-history-opponent-clear>解除</button>`;
    document.getElementById('matchHistoryBody')?.prepend(notice);
  }

  function renderMatchRows_(matches) {
    const body = document.getElementById('matchHistoryBody');
    if (!body) return;
    if (!matches.length) {
      body.innerHTML = `<div class="match-empty">${escapeHtml_(getScopeLabel_())}の戦績はまだありません。</div>`;
      return;
    }

    const historyRows = sortMatchRowsByTime_(matches);

    body.innerHTML = `
      <div class="match-history-list">
        ${historyRows.map(({ item, id: matchId }) => {
          const playedAt = item.playedAt || item.date || item.createdAt || '';
          const opponent = item.opponentDeck || item.opponent || '対面未入力';
          const opponentRace = getOpponentRaceByDeck_(opponent);
          const result = item.result || '';
          const rating = item.rating || '';
          const priority = item.priority || '';
          const memo = item.memo || '';
          const tournamentHtml = renderTournamentSummaryHtml_(item);
          const editing = matchId && editingMatchId_ === matchId;
          const deckName = String(
            getDecks_().find(deck => String(deck?.id || '') === String(item.deckId || ''))?.name || ''
          ).trim();

          const showOwnDeck = activeScope_ !== 'deck';
          return `
            <article class="match-history-item${editing ? ' is-editing' : ''}" data-match-id="${escapeHtml_(matchId)}" data-opponent-race="${escapeHtml_(opponentRace)}"${getMatchHistoryRaceStyle_(opponentRace)}>
              ${editing ? `<div class="match-history-edit-title">戦績を編集${showOwnDeck && deckName ? ` <span>${escapeHtml_(deckName)}</span>` : ''}</div>` : ''}
              <div class="match-history-top"${editing ? ' hidden' : ''}>
                <strong class="match-history-result is-${escapeHtml_(String(result || '').toLowerCase())}">${escapeHtml_(resultLabel_(result))}</strong>
                <span>${escapeHtml_(formatDate_(playedAt))}</span>
              </div>
              <div class="match-history-body-row"${editing ? ' hidden' : ''}>
                <div class="match-history-info">
                  <div class="match-history-meta today-match-decks">
                    ${showOwnDeck && deckName ? `
                      <span class="today-match-own">${escapeHtml_(deckName)}</span>
                      <span class="today-match-vs">vs</span>
                    ` : ''}
                    <span class="today-match-opponent">対面：${escapeHtml_(opponent)}</span>
                    ${rating ? `<span class="match-history-sub">レート：${escapeHtml_(rating)}</span>` : ''}
                    ${priority ? `<span class="match-history-sub">${escapeHtml_(priorityLabel_(priority))}</span>` : ''}
                  </div>
                  ${memo ? `<p class="match-history-memo">${escapeHtml_(memo)}</p>` : ''}
                  ${tournamentHtml}
                </div>

                ${editing ? '' : `
                  <div class="match-history-row-actions">
                    <button
                      type="button"
                      class="btn ghost match-history-edit"
                      data-match-edit="${escapeHtml_(matchId)}"
                      ${matchId ? '' : ' disabled'}
                    >
                      編集
                    </button>

                    <button
                      type="button"
                      class="btn ghost match-history-delete"
                      data-match-delete="${escapeHtml_(matchId)}"
                      aria-label="戦績を削除"
                      ${matchId ? '' : ' disabled'}
                    >
                      🗑
                    </button>
                  </div>
                `}
              </div>

              ${editing ? renderMatchEditForm_(item, matchId) : ''}
            </article>
          `;
        }).join('')}
      </div>
    `;
    body.querySelectorAll('[data-match-edit-form]').forEach(form => {
      renderEditOpponentLabel_(form);
      initEditOpponentDialog_(form);
      updateTournamentEntryMode_(form);
    });
  }

  function setHistoryLoading_() {
    const body = document.getElementById('matchHistoryBody');
    renderSummaryPlaceholder_('戦績を読み込み中...');
    if (body) body.innerHTML = '';
    updateHistoryActions_();
  }

  async function loadMatches_({ replacePending = false } = {}) {
    if (!isLoggedIn_()) {
      renderEmptyHistory_('ログイン後に戦績を表示できます。');
      updateHistoryActions_();
      return;
    }

    if (matchesLoading_ && !replacePending) return;

    updateScopeTitle_();
    updateEntryState_();
    matchesLoading_ = true;
    matchesLoadFailed_ = false;
    setHistoryLoading_();
    renderRecentMatches_();

    const requestId = ++loadMatchesRequestId_;
    try {
      const listRes = await window.AccountMatchResults?.list?.({ limit: 1000 });
      if (requestId !== loadMatchesRequestId_) return;
      if (!listRes?.ok) throw new Error(listRes?.error || '戦績を読み込めませんでした。');
      cachedMatches_ = normalizeMatches_(listRes);
      rememberTournamentNames_(cachedMatches_.flatMap(match => getFullTournament_(match)?.names || []));
      if (editingMatchId_ && !cachedMatches_.some(item => getMatchId_(item) === editingMatchId_)) editingMatchId_ = '';
      matchesLoaded_ = true;
      matchesDirty_ = false;
      matchesLoading_ = false;
      renderAllTournamentNameHistories_();
      renderCurrentMatches_();
    } catch (e) {
      if (requestId !== loadMatchesRequestId_) return;
      matchesLoadFailed_ = true;
      renderEmptyHistory_('戦績を読み込めませんでした。');
    } finally {
      if (requestId === loadMatchesRequestId_) {
        matchesLoading_ = false;
        if (matchesLoadFailed_) renderRecentMatches_();
        updateHistoryActions_();
      }
    }
  }

  function renderCurrentMatches_() {
    renderRecentMatches_();
    updateScopeTitle_();
    updateEntryState_();

    if (!isLoggedIn_()) {
      renderEmptyHistory_('ログイン後に戦績を表示できます。');
      return;
    }

    if (matchesLoading_) {
      setHistoryLoading_();
      return;
    }

    if (!isCurrentHistoryLoaded_()) {
      renderEmptyHistory_('更新すると戦績を取得します。');
      updateHistoryActions_();
      return;
    }

    const matches = getVisibleMatches_();
    const summary = buildSummaryFromMatches_(matches);
    if (summaryOpponentHistoryFilter_ && !summary.byOpponent[summaryOpponentHistoryFilter_]) summaryOpponentHistoryFilter_ = '';
    renderSummary_(summary);
    renderOpponentFilteredHistory_(matches);
    updateHistoryActions_();
  }

  function updateEntryState_() {
    const form = document.getElementById('matchEntryForm');
    const deckIdInput = document.getElementById('matchEntryDeckId');
    const playedAt = document.getElementById('matchEntryPlayedAt');
    const deck = getActiveDeck_();
    const enabled = isLoggedIn_();

    if (deckIdInput) deckIdInput.value = enabled && deck?.id ? deck.id : '';
    if (playedAt && !playedAt.value) playedAt.value = formatNow_();
    renderEntryDeckLabel_();

    if (!form) return;
    Array.from(form.elements).forEach(el => {
      if (el.name === 'deckId') return;
      el.disabled = !enabled;
    });
  }

  function prepareMatchEntryValidation_(form) {
    if (!form) return;

    const resultInputs = Array.from(form.querySelectorAll('input[name="result"]'));
    resultInputs.forEach(input => input.setCustomValidity(''));
    if (!isTournamentBo3_(form) && !form.elements.result?.value) {
      resultInputs[0]?.setCustomValidity('勝敗の項目を選択してください。');
    }
    if (!String(form.elements.deckId?.value || '').trim()) {
      showMatchEntryToast_('自分のデッキを選択してください');
      return;
    }
    if (!String(form.elements.opponentDeck?.value || '').trim()) {
      showMatchEntryToast_('対戦デッキを選択してください');
      return;
    }
  }

  function selectDeck_(index) {
    const decks = getDecks_();
    if (!decks[index] || activeDeckIndex_ === index) {
      activeDeckIndex_ = -1;
      activeScope_ = 'overall';
    } else {
      activeDeckIndex_ = index;
      activeScope_ = 'deck';
    }
    renderDecks_();
    renderCurrentMatches_();
  }

  function toggleScope_() {
    if (activeScope_ === 'deck') {
      activeScope_ = 'overall';
    } else if (getActiveDeck_()) {
      activeScope_ = 'deck';
    }
    renderDecks_();
    renderCurrentMatches_();
  }

  function getTournamentPanel_(form) {
    return form?.querySelector?.('[data-match-tournament-panel]') || null;
  }

  function getTournamentNames_(form) {
    const panel = getTournamentPanel_(form);
    if (!panel) return [];
    return Array.from(panel.querySelectorAll('[data-tournament-name-value]'))
      .map(item => String(item.dataset.tournamentNameValue || '').trim())
      .filter(Boolean);
  }

  function renderTournamentNames_(form, names) {
    const panel = getTournamentPanel_(form);
    const root = panel?.querySelector('[data-tournament-name-list]');
    if (!root) return;

    const list = Array.from(new Set((Array.isArray(names) ? names : getTournamentNames_(form))
      .map(name => String(name || '').trim())
      .filter(Boolean)))
      .slice(0, TOURNAMENT_NAME_MAX_COUNT_);
    root.innerHTML = list.map(name => `
      <button type="button" class="match-tournament-name-chip" data-tournament-name-value="${escapeHtml_(name)}">
        <span class="match-tournament-name-label">${escapeHtml_(name)}</span>
        <span class="match-tournament-name-remove" aria-hidden="true">×</span>
      </button>
    `).join('');
    renderTournamentNameHistory_(form);
  }

  function addTournamentName_(form, rawValue) {
    const value = String(rawValue || '').trim();
    if (!value) return;
    const names = getTournamentNames_(form);
    rememberTournamentNames_(value);
    if (form?.elements?.entryMode) {
      // 入力または履歴から選んだ大会で、現在の1件を置き換える。
      renderTournamentNames_(form, [value]);
      renderAllTournamentNameHistories_();
      return;
    }
    if (names.includes(value)) {
      renderTournamentNameHistory_(form);
      return;
    }
    if (names.length >= TOURNAMENT_NAME_MAX_COUNT_) {
      showMatchEntryToast_(`大会名は${TOURNAMENT_NAME_MAX_COUNT_}件まで追加できます`);
      renderAllTournamentNameHistories_();
      return;
    }
    renderTournamentNames_(form, names.concat(value));
    renderAllTournamentNameHistories_();
  }

  function getTournamentGameCount_(form) {
    const format = String(form?.elements?.tournamentFormat?.value || 'bo1').toLowerCase();
    return format === 'bo3' ? 3 : 1;
  }

  function readTournamentGames_(form) {
    return TOURNAMENT_GAME_LABELS_.map((label, index) => {
      const input = form?.querySelector?.(`input[name="tournamentGame${index + 1}"]:checked`);
      return input ? { game: index + 1, label, result: input.value } : null;
    }).filter(Boolean);
  }

  function renderTournamentGames_(form) {
    const root = form?.querySelector?.('[data-tournament-games]');
    if (!root) return;

    const selected = new Map(readTournamentGames_(form).map(item => [item.game, item.result]));
    const count = getTournamentGameCount_(form);
    root.innerHTML = TOURNAMENT_GAME_LABELS_.slice(0, count).map((label, index) => {
      const gameNo = index + 1;
      const name = `tournamentGame${gameNo}`;
      const result = selected.get(gameNo) || '';
      return `
        <fieldset class="match-tournament-game">
          <legend>${escapeHtml_(label)}</legend>
          <div class="match-choice-buttons">
            <label class="match-choice-button">
              <input type="radio" name="${name}" value="win"${result === 'win' ? ' checked' : ''}>
              <span>勝ち</span>
            </label>
            <label class="match-choice-button">
              <input type="radio" name="${name}" value="lose"${result === 'lose' ? ' checked' : ''}>
              <span>負け</span>
            </label>
          </div>
        </fieldset>
      `;
    }).join('');
  }

  function readTournamentFromForm_(form) {
    const panel = getTournamentPanel_(form);
    if (!panel || !isTournamentEntry_(form)) return null;

    const names = getTournamentNames_(form);
    const selectedRound = form.elements.tournamentRound?.selectedOptions[0];
    const rounds = selectedRound?.dataset.legacyRounds
      ? JSON.parse(selectedRound.dataset.legacyRounds)
      : [String(selectedRound?.value || '').trim()].filter(Boolean);
    const opponent = String(form.elements.tournamentOpponent?.value || '').trim();
    const format = String(form.elements.tournamentFormat?.value || '').trim().toUpperCase();
    const games = format === 'BO1'
      ? (form.elements.result?.value ? [{ game: 1, label: TOURNAMENT_GAME_LABELS_[0], result: form.elements.result.value }] : [])
      : readTournamentGames_(form);
    const hasValue = names.length || rounds.length || opponent || games.length;
    if (!hasValue) return null;

    return {
      names,
      rounds,
      opponent,
      format,
      games,
    };
  }

  function isTournamentEntry_(form) {
    return form?.elements?.entryMode?.value === 'tournament';
  }

  function isTournamentBo3_(form) {
    return isTournamentEntry_(form) && getTournamentGameCount_(form) === 3;
  }

  function getBo3EntryResult_(games) {
    if (![1, 2].every(no => games.some(game => game.game === no))) return '';
    for (const result of ['win', 'lose']) {
      if (games.filter(game => game.result === result).length >= 2) return result;
    }
    return '';
  }

  function updateTournamentEntryMode_(form) {
    const panel = getTournamentPanel_(form);
    if (!panel || !form.elements.entryMode) return;
    const tournamentMode = isTournamentEntry_(form);
    const bo3 = isTournamentBo3_(form);
    panel.hidden = !tournamentMode;
    form.querySelector('[data-match-entry-format]').hidden = !tournamentMode;
    form.elements.tournamentOpponent.hidden = !tournamentMode;
    form.querySelector('[data-match-standard-choices]').hidden = bo3;
    form.querySelectorAll('input[name="result"]').forEach(input => {
      input.required = !bo3;
      input.setCustomValidity('');
    });
    panel.querySelector('[data-match-bo3-score]').hidden = !bo3;
    panel.querySelector('[data-tournament-games]').hidden = !bo3;
    if (!bo3) return;

    const games = readTournamentGames_(form);
    const first = games.find(game => game.game === 1);
    const second = games.find(game => game.game === 2);
    // 第3戦は1勝1敗になってから表示する。
    const third = panel.querySelectorAll('.match-tournament-game')[2];
    if (third) {
      third.hidden = !first || !second || first.result === second.result;
      if (third.hidden) third.querySelectorAll('input').forEach(input => { input.checked = false; });
    }
    const effectiveGames = readTournamentGames_(form);
    const wins = effectiveGames.filter(game => game.result === 'win').length;
    const losses = effectiveGames.filter(game => game.result === 'lose').length;
    panel.querySelector('[data-match-bo3-score]').textContent =
      wins + '勝' + losses + '敗' + (getBo3EntryResult_(effectiveGames)
        ? '（確定）' : (effectiveGames.length < 2 ? ' · 1勝1敗で第3戦' : ''));
  }

  function getEntryMatchResult_(form) {
    return isTournamentBo3_(form)
      ? getBo3EntryResult_(readTournamentGames_(form))
      : form.elements.result?.value || '';
  }

  function getTournamentDraftState_(form) {
    const panel = getTournamentPanel_(form);
    if (!panel) return { hasValue: false, isComplete: false, tournament: null };

    const tournament = readTournamentFromForm_(form);
    if (!tournament) return { hasValue: false, isComplete: false, tournament: null };

    const hasName = tournament.names.length > 0;
    const hasRound = tournament.rounds.length > 0;
    const hasGameResult = tournament.format === 'BO3'
      ? !!getBo3EntryResult_(tournament.games)
      : tournament.games.length === 1;
    return {
      hasValue: true,
      isComplete: hasName && hasRound && hasGameResult,
      tournament,
    };
  }

  function getTournamentGameMatchResult_(tournament) {
    const games = Array.isArray(tournament?.games) ? tournament.games : [];
    const winCount = games.filter(game => String(game?.result || '').toLowerCase() === 'win').length;
    const loseCount = games.filter(game => String(game?.result || '').toLowerCase() === 'lose').length;
    if (winCount === loseCount) return '';
    return winCount > loseCount ? 'win' : 'lose';
  }

  function getTournamentResultMismatchMessage_(form, tournament, matchResult) {
    if (!tournament) return '';
    const result = String(matchResult || '').trim().toLowerCase();
    if (!['win', 'lose'].includes(result)) return '';

    const expectedCount = getTournamentGameCount_(form);
    const games = Array.isArray(tournament.games) ? tournament.games : [];
    if (games.length < expectedCount) return '';

    const gameResult = getTournamentGameMatchResult_(tournament);
    if (!gameResult || gameResult === result) return '';
    return '全体の勝敗と大会の勝敗詳細が一致していません';
  }

  function normalizeTournamentText_(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function normalizeTournamentValue_(value) {
    let data = value;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch (_) {
        data = null;
      }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

    const names = (Array.isArray(data.names) ? data.names : [data.name])
      .map(normalizeTournamentText_)
      .filter(Boolean);
    const rounds = (Array.isArray(data.rounds) ? data.rounds : [data.round])
      .map(normalizeTournamentText_)
      .filter(Boolean);
    if (!names.length || !rounds.length) return null;

    return { names, rounds };
  }

  function getMatchTournament_(match) {
    return normalizeTournamentValue_(
      match?.tournament || match?.tournamentInfo || match?.tournamentJson || match?.tournamentJSON
    );
  }

  function hasTournamentDuplicate_(tournament, matches, excludeMatchId) {
    const next = normalizeTournamentValue_(tournament);
    if (!next) return false;

    const nameSet = new Set(next.names);
    const roundSet = new Set(next.rounds);
    const excludeId = String(excludeMatchId || '').trim();
    return (Array.isArray(matches) ? matches : []).some(match => {
      if (excludeId && getMatchId_(match) === excludeId) return false;
      const current = getMatchTournament_(match);
      if (!current) return false;
      return current.names.some(name => nameSet.has(name)) &&
        current.rounds.some(round => roundSet.has(round));
    });
  }

  function areTournamentDuplicateKeysEqual_(left, right) {
    const a = normalizeTournamentValue_(left);
    const b = normalizeTournamentValue_(right);
    if (!a && !b) return true;
    if (!a || !b) return false;

    const aNames = new Set(a.names);
    const aRounds = new Set(a.rounds);
    const sameNames = a.names.length === b.names.length && b.names.every(name => aNames.has(name));
    const sameRounds = a.rounds.length === b.rounds.length && b.rounds.every(round => aRounds.has(round));
    return sameNames && sameRounds;
  }

  async function getMatchesForTournamentDuplicateCheck_() {
    if (matchesLoaded_ && !matchesDirty_) return cachedMatches_;

    const listRes = await window.AccountMatchResults?.list?.({ limit: 1000 });
    if (!listRes?.ok) {
      throw new Error(listRes?.error || '戦績の重複確認に失敗しました。');
    }

    cachedMatches_ = normalizeMatches_(listRes);
    matchesLoaded_ = true;
    matchesDirty_ = false;
    return cachedMatches_;
  }

  async function isDuplicateTournamentEntry_(payload, excludeMatchId) {
    if (!normalizeTournamentValue_(payload?.tournament)) return false;
    const matches = await getMatchesForTournamentDuplicateCheck_();
    return hasTournamentDuplicate_(payload.tournament, matches, excludeMatchId);
  }

  function resetTournamentForm_(form) {
    const panel = getTournamentPanel_(form);
    if (!panel) return;

    renderTournamentNames_(form, []);
    const nameInput = panel.querySelector('[data-tournament-name-input]');
    if (nameInput) nameInput.value = '';
    const roundSelect = panel.querySelector('select[name="tournamentRound"]');
    if (roundSelect) roundSelect.value = '';
    panel.querySelectorAll('input[name="tournamentRound"]').forEach(input => {
      input.checked = false;
    });
    if (form.elements.tournamentOpponent) form.elements.tournamentOpponent.value = '';
    const bo1 = form.querySelector('input[name="tournamentFormat"][value="bo1"]');
    if (bo1) bo1.checked = true;
    renderTournamentGames_(form);
  }

  async function submitMatch_(form) {
    prepareMatchEntryValidation_(form);
    const deckId = form.elements.deckId?.value || '';
    const submit = document.getElementById('matchEntrySubmit');
    if (!isLoggedIn_()) {
      scheduleLoginRequiredPrompt_();
      form.reportValidity?.();
      return;
    }
    if (!deckId) {
      const deckInput = form.querySelector('input[name="entryDeckIndex"]');
      if (deckInput) {
        deckInput.setCustomValidity('使用デッキを選択してください。');
        deckInput.reportValidity();
        deckInput.setCustomValidity('');
      }
      showMatchEntryToast_('自分のデッキを選択してください');
      return;
    }
    if (!form.elements.opponentDeck.value) {
      for (const id of ['matchOpponentLabel', 'matchOpponentDesktopLabel']) {
        renderFieldLabelValue_(document.getElementById(id), '対戦デッキ：', '未選択（選択してください）', true);
      }
      showMatchEntryToast_('対戦デッキを選択してください');
      return;
    }
    const resultInputs = Array.from(form.querySelectorAll('input[name="result"]'));
    resultInputs.forEach(input => input.setCustomValidity(''));
    const entryResult = getEntryMatchResult_(form);
    if (!entryResult) {
      if (isTournamentBo3_(form)) {
        showMatchEntryToast_('BO3はどちらかが2勝するまで勝敗を入力してください。');
        return;
      }
      const resultInput = resultInputs[0];
      resultInput?.setCustomValidity('勝敗の項目を選択してください。');
      resultInput?.reportValidity();
      return;
    }

    if (isTournamentEntry_(form)) {
      const nameInput = form.querySelector('[data-tournament-name-input]');
      const pendingName = nameInput?.value.trim();
      if (pendingName) {
        addTournamentName_(form, pendingName);
        nameInput.value = '';
      }
    }
    const draft = getTournamentDraftState_(form);
    if (isTournamentEntry_(form) && !draft.isComplete) {
      showMatchEntryToast_('大会名とラウンドを選択してください。');
      return;
    }

    const payload = {
      deckId,
      playedAt: form.elements.playedAt.value,
      result: entryResult,
      opponentDeck: form.elements.opponentDeck.value,
      rating: '',
      priority: isTournamentBo3_(form) ? '' : (form.elements.priority?.value || ''),
      memo: form.elements.memo.value,
      tournament: draft.tournament,
    };

    const tournamentMismatchMessage = getTournamentResultMismatchMessage_(form, payload.tournament, payload.result);
    if (tournamentMismatchMessage) {
      showMatchEntryToast_(tournamentMismatchMessage);
      return;
    }

    if (submit) {
      submit.disabled = true;
      submit.classList.add('is-loading');
      submit.setAttribute('aria-busy', 'true');
      submit.dataset.defaultText = submit.dataset.defaultText || submit.textContent || '登録';
      submit.textContent = '登録中...';
    }

    try {
      if (await isDuplicateTournamentEntry_(payload)) {
        showMatchEntryToast_('同じ大会・同じラウンドの戦績はすでに登録されています。');
        return;
      }

      const res = await window.AccountMatchResults?.add?.(payload);
      if (!res?.ok) {
        window.alert?.(res?.error || '登録に失敗しました。');
        return;
      }

      form.elements.opponentDeck.value = '';
      renderOpponentLabel_();
      renderOpponentPicker_();
      form.querySelectorAll('input[name="result"], input[name="priority"]').forEach(input => {
        input.checked = false;
      });
      form.elements.memo.value = '';
      resetTournamentForm_(form);
      updateTournamentEntryMode_(form);
      form.elements.playedAt.value = formatNow_();
      activeScope_ = deckId ? 'deck' : 'overall';
      matchesDirty_ = true;
      renderCurrentMatches_();
      void refreshRecentMatches_(true);
      showMatchEntryToast_('戦績を登録しました');
    } catch (e) {
      window.alert?.(e?.message || '登録に失敗しました。');
    } finally {
      if (submit) {
        submit.disabled = false;
        submit.classList.remove('is-loading');
        submit.removeAttribute('aria-busy');
        submit.textContent = submit.dataset.defaultText || '登録';
      }
      updateEntryState_();
    }
  }

  // 入力した日付だけを変え、元の対戦時刻を端末の表示基準で維持する。
  function replaceMatchPlayedDate_(match, value) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!parts) return '';
    const [, year, month, day] = parts.map(Number);
    const time = getMatchHistoryTime_(match);
    const next = Number.isFinite(time) ? new Date(time) : new Date(0);
    if (!Number.isFinite(time)) next.setHours(0, 0, 0, 0);
    next.setFullYear(year, month - 1, day);
    if (next.getFullYear() !== year || next.getMonth() !== month - 1 || next.getDate() !== day) return '';
    return next.toISOString();
  }

  async function saveMatchEdit_(form) {
    const matchId = String(form?.dataset?.matchEditForm || '').trim();
    const original = cachedMatches_.find(item => getMatchId_(item) === matchId);
    const submit = form?.querySelector('.match-history-save');
    if (!matchId || !original || !form) return;

    const opponentDeck = String(form.elements.opponentDeck?.value || '').trim();
    if (!opponentDeck) {
      showMatchEntryToast_('対戦デッキを選択してください。');
      form.querySelector('[data-edit-opponent-open]')?.focus({ preventScroll: true });
      return;
    }

    const result = getEntryMatchResult_(form);
    if (!result) {
      showMatchEntryToast_('勝敗を入力してください。BO3はどちらかが2勝すると確定します。');
      return;
    }
    if (isTournamentEntry_(form)) {
      const nameInput = form.querySelector('[data-tournament-name-input]');
      if (nameInput?.value.trim()) {
        addTournamentName_(form, nameInput.value);
        nameInput.value = '';
      }
    }
    const draft = getTournamentDraftState_(form);
    if (isTournamentEntry_(form) && !draft.isComplete) {
      showMatchEntryToast_('大会名とラウンドを選択してください。');
      return;
    }

    const chosenDate = String(form.elements.playedDate?.value || '');
    const dateChanged = chosenDate !== getMatchDateValue_(original);
    const playedAt = dateChanged ? replaceMatchPlayedDate_(original, chosenDate) : original.playedAt || '';
    if (!chosenDate || (dateChanged && !playedAt)) {
      showMatchEntryToast_('有効な対戦日を入力してください。');
      form.elements.playedDate?.focus();
      return;
    }

    const payload = {
      matchId,
      deckId: getMatchDeckId_(original),
      playedAt,
      result,
      opponentDeck,
      rating: original.rating || '',
      priority: isTournamentBo3_(form) ? '' : (form.elements.priority?.value || ''),
      memo: form.elements.memo?.value || '',
      tournament: draft.tournament,
    };

    const tournamentMismatchMessage = getTournamentResultMismatchMessage_(form, payload.tournament, payload.result);
    if (tournamentMismatchMessage) {
      showMatchEntryToast_(tournamentMismatchMessage);
      return;
    }

    if (submit) {
      submit.disabled = true;
      submit.classList.add('is-loading');
      submit.setAttribute('aria-busy', 'true');
      submit.dataset.defaultText = submit.dataset.defaultText || submit.textContent || '保存';
      submit.textContent = '保存中...';
    }

    try {
      const tournamentChanged = !areTournamentDuplicateKeysEqual_(
        payload.tournament,
        original?.tournament || original?.tournamentInfo || original?.tournamentJson || original?.tournamentJSON
      );
      if (tournamentChanged && await isDuplicateTournamentEntry_(payload, matchId)) {
        showMatchEntryToast_('同じ大会・同じラウンドの戦績はすでに登録されています');
        return;
      }

      const res = await window.AccountMatchResults?.update?.(payload);
      if (!res?.ok) {
        // 更新できないサーバーでも削除・再登録で代用しない。
        const message = isMatchUpdateUnsupported_(res)
          ? '戦績の編集にはサーバーの更新が必要です。元の戦績は削除していません。'
          : (res?.error || '戦績を保存できませんでした。');
        window.alert?.(message);
        return;
      }

      // 古い更新APIが日付を保存しなかった場合に、成功表示だけ出さない。
      if (dateChanged) {
        let savedPlayedAt = res.playedAt;
        if (!savedPlayedAt) {
          const refreshed = await window.AccountMatchResults?.list?.({ limit: 1000 });
          const saved = refreshed?.ok && normalizeMatches_(refreshed).find(item => getMatchId_(item) === matchId);
          savedPlayedAt = saved?.playedAt;
        }
        if (!savedPlayedAt || getMatchHistoryTime_({ playedAt: savedPlayedAt }) !== Date.parse(playedAt)) {
          matchesDirty_ = true;
          window.alert?.('対戦日の保存を確認できませんでした。戦績を再取得して確認してください。');
          return;
        }
      }

      editingMatchId_ = '';
      const patch = { ...payload };
      if (!dateChanged) delete patch.playedAt;
      updateCachedMatch_(matchId, patch);
      renderCurrentMatches_();
      showMatchEntryToast_('戦績を編集しました');
    } catch (e) {
      window.alert?.(e?.message || '保存に失敗しました。');
    } finally {
      if (submit) {
        submit.disabled = false;
        submit.classList.remove('is-loading');
        submit.removeAttribute('aria-busy');
        submit.textContent = submit.dataset.defaultText || '保存';
      }
    }
  }

  function bindEvents_() {
    document.addEventListener('click', event => {
      const tournamentNameAdd = event.target.closest('[data-tournament-name-add]');
      if (tournamentNameAdd) {
        const form = tournamentNameAdd.closest('form');
        const input = form?.querySelector('[data-tournament-name-input]');
        addTournamentName_(form, input?.value);
        if (input) input.value = '';
        return;
      }

      const tournamentNameHistory = event.target.closest('[data-tournament-name-history-value]');
      if (tournamentNameHistory) {
        const form = tournamentNameHistory.closest('form');
        addTournamentName_(form, tournamentNameHistory.dataset.tournamentNameHistoryValue);
        return;
      }

      const tournamentNameChip = event.target.closest('[data-tournament-name-value]');
      if (tournamentNameChip) {
        const form = tournamentNameChip.closest('form');
        const value = String(tournamentNameChip.dataset.tournamentNameValue || '').trim();
        renderTournamentNames_(form, getTournamentNames_(form).filter(name => name !== value));
        return;
      }

      const tabButton = event.target.closest('[data-match-tab]');
      if (tabButton) {
        showMatchTab_(tabButton.dataset.matchTab);
        return;
      }

      const viewTab = event.target.closest('[data-match-view-tab]');
      if (viewTab) {
        const next = viewTab.dataset.matchViewTab === 'history' ? 'history' : 'entry';

        document.querySelectorAll('[data-match-view-tab]').forEach(button => {
          const active = button.dataset.matchViewTab === next;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-selected', active ? 'true' : 'false');
        });

        document.querySelectorAll('[data-match-view-panel]').forEach(panel => {
          const active = panel.dataset.matchViewPanel === next;
          panel.classList.toggle('is-active', active);
          panel.hidden = !active;
        });

        if (next === 'history' && !matchesLoaded_ && !matchesLoading_) {
          loadMatches_();
        } else if (next === 'history') {
          renderCurrentMatches_();
        }
        return;
      }

      const rangeButton = event.target.closest('[data-match-summary-range]');
      if (rangeButton) {
        const range = rangeButton.dataset.matchSummaryRange === 'recent' ? 'recent' : 'all';
        const onlyRecent = range === 'recent';
        if (summaryRecentOnly_ !== onlyRecent) {
          summaryRecentOnly_ = onlyRecent;
          renderCurrentMatches_();
          document.querySelector(`[data-match-summary-range="${range}"]`)?.focus({ preventScroll: true });
        }
        return;
      }

      if (event.target.closest('[data-match-summary-filter-open]')) {
        openSummaryFilterDialog_();
        return;
      }

      const opponentHistory = event.target.closest('[data-match-history-opponent]');
      const clearOpponentHistory = event.target.closest('[data-match-history-opponent-clear]');
      if (opponentHistory || clearOpponentHistory) {
        const previous = summaryOpponentHistoryFilter_;
        const name = opponentHistory?.dataset.matchHistoryOpponent || '';
        summaryOpponentHistoryFilter_ = name === previous ? '' : name;
        const buttons = Array.from(document.querySelectorAll('[data-match-history-opponent]'));
        buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.matchHistoryOpponent === summaryOpponentHistoryFilter_)));
        renderOpponentFilteredHistory_(getVisibleMatches_());
        if (clearOpponentHistory) {
          (buttons.find(button => button.dataset.matchHistoryOpponent === previous)
            || document.querySelector('[data-match-summary-chart-more]:not([hidden])'))?.focus();
        }
        return;
      }

      const graphToggle = event.target.closest('[data-match-opponents-toggle]');
      if (graphToggle) {
        summaryOpponentsOpen_ = !summaryOpponentsOpen_;
        graphToggle.setAttribute('aria-expanded', String(summaryOpponentsOpen_));
        document.getElementById('matchOpponentStatsContent').dataset.open = String(summaryOpponentsOpen_);
        if (!summaryOpponentsOpen_) setExtraOpponentsOpen_(false);
        return;
      }

      if (event.target.closest('[data-match-summary-chart-more]')) {
        setExtraOpponentsOpen_(true, true);
        return;
      }

      if (event.target.closest('[data-match-summary-chart-less]')) {
        setExtraOpponentsOpen_(false, true);
        return;
      }

      const imageSave = event.target.closest('.match-summary-image-save');
      if (imageSave) {
        event.preventDefault();
        openMatchExportDialog_(imageSave);
        return;
      }

      const summaryDeckSelect = event.target.closest('[data-match-summary-deck-select]');
      if (summaryDeckSelect) {
        event.preventDefault();
        openSummaryDeckSelectModal_(summaryDeckSelect);
        return;
      }

      const summaryDeckPeek = event.target.closest('[data-match-summary-deck-peek-index]');
      if (summaryDeckPeek) {
        event.preventDefault();
        showMatchDeckPeek_(Number(summaryDeckPeek.dataset.matchSummaryDeckPeekIndex), summaryDeckPeek);
        return;
      }

      const summaryDeckOption = event.target.closest('[data-match-summary-deck-option]');
      if (summaryDeckOption) {
        event.preventDefault();
        selectSummaryDeckFromModal_(Number(summaryDeckOption.dataset.matchSummaryDeckOption));
        return;
      }

      if (event.target.closest('[data-match-summary-deck-select-close]')) {
        event.preventDefault();
        closeSummaryDeckSelectModal_();
        return;
      }

      const deckButton = event.target.closest('[data-deck-index]');
      if (deckButton) {
        selectDeck_(Number(deckButton.dataset.deckIndex));
        return;
      }

      const deckPeek = event.target.closest('[data-match-deck-peek-index]');
      if (deckPeek) {
        event.preventDefault();
        const index = Number(deckPeek.dataset.matchDeckPeekIndex);
        const overlay = document.getElementById('match-deckpeek-overlay');
        if (overlay?.style.display === 'block' && overlay.dataset.deckIndex === String(index)) {
          hideMatchDeckPeek_();
        } else {
          showMatchDeckPeek_(index, deckPeek);
        }
        return;
      }

      const opponentTierOpen = event.target.closest('[data-opponent-tier-open]');
      if (opponentTierOpen) {
        toggleOpponentTierPanel_(opponentTierOpen);
        return;
      }

      const opponentTierDeck = event.target.closest('[data-opponent-tier-deck]');
      if (opponentTierDeck) {
        const editForm = opponentTierDeck.closest('[data-match-edit-form]');
        if (editForm) {
          if (opponentTierDeck.dataset.opponentTierRace) editForm.dataset.editOpponentRace = opponentTierDeck.dataset.opponentTierRace;
          setEditOpponentDeck_(editForm, opponentTierDeck.dataset.opponentTierDeck);
          return;
        }
        selectOpponentTierDeck_(
          opponentTierDeck.dataset.opponentTierDeck,
          opponentTierDeck.dataset.opponentTierRace
        );
        return;
      }


      const inputToggle = event.target.closest('[data-match-input-toggle]');
      if (inputToggle) {
        const box = inputToggle.closest('.match-input-box');
        const collapsed = !box.classList.contains('is-collapsed');
        box.classList.toggle('is-collapsed', collapsed);
        inputToggle.textContent = collapsed ? '▲' : '▼';
        inputToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        return;
      }

      if (event.target.closest('#recentMatchRetry')) {
        if (!isLoggedIn_() || !matchesLoadFailed_ || matchesLoading_) return;
        // ボタンが隠れたあとも、キーボードの操作位置を左欄に残す。
        document.getElementById('recentMatchListTitle')?.focus({ preventScroll: true });
        void loadMatches_();
        return;
      }

      if (event.target.closest('#matchHistoryRefresh')) {
        if (shouldShowHistoryRefresh_()) loadMatches_();
        return;
      }

      const matchEdit = event.target.closest('[data-match-edit]');
      if (matchEdit) {
        const matchId = String(matchEdit.dataset.matchEdit || '').trim();
        if (matchId) {
          editingMatchId_ = matchId;
          renderCurrentMatches_();
        }
        return;
      }

      const matchDelete = event.target.closest('[data-match-delete]');
      if (matchDelete) {
        const matchId = String(matchDelete.dataset.matchDelete || '').trim();
        if (!matchId) return;

        const ok = window.confirm?.('この戦績を削除しますか？');
        if (!ok) return;

        (async () => {
          try {
            const res = await window.AccountMatchResults?.remove?.(matchId);

            if (!res?.ok) {
              window.alert?.(res?.error || '削除に失敗しました。');
              return;
            }

            cachedMatches_ = cachedMatches_.filter(
              item => getMatchId_(item) !== matchId
            );

            if (editingMatchId_ === matchId) {
              editingMatchId_ = '';
            }

            renderCurrentMatches_();

          } catch (e) {
            window.alert?.(e?.message || '削除に失敗しました。');
          }
        })();

        return;
      }

      const matchEditCancel = event.target.closest('[data-match-edit-cancel]');
      if (matchEditCancel) {
        editingMatchId_ = '';
        renderCurrentMatches_();
        return;
      }

      const editOpponentRaceTab = event.target.closest('[data-edit-opponent-race-tab]');
      if (editOpponentRaceTab) {
        const form = editOpponentRaceTab.closest('[data-match-edit-form]');
        if (form) {
          form.dataset.editOpponentRace = editOpponentRaceTab.dataset.editOpponentRaceTab || '';
          renderEditOpponentPicker_(form);
        }
        return;
      }

      const editOpponentDelete = event.target.closest('[data-edit-opponent-delete]');
      if (editOpponentDelete) {
        const form = editOpponentDelete.closest('[data-match-edit-form]');
        if (form) {
          deleteEditCustomOpponentDeck_(
            form,
            editOpponentDelete.dataset.editOpponentRace,
            editOpponentDelete.dataset.editOpponentDelete
          );
        }
        return;
      }

      const editOpponentAdd = event.target.closest('[data-edit-opponent-add]');
      if (editOpponentAdd) {
        const form = editOpponentAdd.closest('[data-match-edit-form]');
        const race = editOpponentAdd.dataset.editOpponentAdd;
        const input = form?.querySelector(`[data-edit-opponent-add-input="${CSS.escape(race)}"]`);
        addEditCustomOpponentDeck_(form, race, input?.value);
        if (input) input.value = '';
        return;
      }

      const editOpponentOption = event.target.closest('[data-edit-opponent-name]');
      if (editOpponentOption) {
        const form = editOpponentOption.closest('[data-match-edit-form]');
        if (form) setEditOpponentDeck_(form, editOpponentOption.dataset.editOpponentName);
        return;
      }

      const opponentRaceTab = event.target.closest('[data-opponent-race-tab]');
      if (opponentRaceTab) {
        activeOpponentRace_ = opponentRaceTab.dataset.opponentRaceTab || '';
        renderOpponentPicker_();
        return;
      }

      const opponentDelete = event.target.closest('[data-opponent-delete]');
      if (opponentDelete) {
        deleteCustomOpponentDeck_(opponentDelete.dataset.opponentRace, opponentDelete.dataset.opponentDelete);
        return;
      }

      const opponentAdd = event.target.closest('[data-opponent-add]');
      if (opponentAdd) {
        const race = opponentAdd.dataset.opponentAdd;
        const input = Array.from(document.querySelectorAll('[data-opponent-add-input]'))
          .find(el => el.dataset.opponentAddInput === race);
        addCustomOpponentDeck_(race, input?.value);
        if (input) input.value = '';
        return;
      }

      const opponentOption = event.target.closest('[data-opponent-name]');
      if (opponentOption) {
        setOpponentDeck_(opponentOption.dataset.opponentName);
      }
    });

    document.addEventListener('pointerdown', event => {
      const priorityChoice = event.target.closest('.match-choice-button');
      const priorityRadio = priorityChoice?.querySelector?.('input[type="radio"][name="priority"]');
      if (!priorityRadio) return;
      priorityRadio.dataset.wasChecked = priorityRadio.checked ? 'true' : 'false';
    });

    document.addEventListener('click', event => {
      const priorityChoice = event.target.closest('.match-choice-button');
      const priorityRadio = priorityChoice?.querySelector?.('input[type="radio"][name="priority"]');
      if (priorityRadio && priorityRadio.dataset.wasChecked === 'true') {
        event.preventDefault();
        priorityRadio.checked = false;
        delete priorityRadio.dataset.wasChecked;
        priorityRadio.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      if (priorityRadio) delete priorityRadio.dataset.wasChecked;

      const deckChoice = event.target.closest('.match-entry-deck-choice');
      if (!deckChoice) return;
      if (event.target.closest('[data-match-deck-peek-index]')) return;

      const deckRadio = deckChoice.querySelector('input[name="entryDeckIndex"]');
      const index = Number(deckRadio?.value);
      if (!deckRadio || !getDecks_()[index]) return;

      if (deckRadio.checked && activeDeckIndex_ === index) {
        event.preventDefault();
        selectDeck_(index);
      }
    });

    document.addEventListener('submit', event => {
      const form = event.target.closest('#matchEntryForm');
      const editForm = event.target.closest('[data-match-edit-form]');
      if (!form && !editForm) return;
      event.preventDefault();
      if (form) submitMatch_(form);
      else saveMatchEdit_(editForm);
    });

    document.addEventListener('click', event => {
      if (!event.target.closest('#matchEntrySubmit')) return;
      prepareMatchEntryValidation_(document.getElementById('matchEntryForm'));
    }, true);

    document.addEventListener('invalid', event => {
      const resultInput = event.target.closest?.('#matchEntryForm input[name="result"]');
      if (!resultInput) return;
      resultInput.setCustomValidity('勝敗の項目を選択してください。');
    }, true);

    document.addEventListener('change', event => {
      const tournamentFormat = event.target.closest('input[name="tournamentFormat"]');
      if (tournamentFormat) {
        const form = tournamentFormat.closest('form');
        renderTournamentGames_(form);
        updateTournamentEntryMode_(form);
        return;
      }

      if (event.target.matches('input[name="entryMode"], [data-tournament-games] input') && event.target.form?.elements.entryMode) {
        updateTournamentEntryMode_(event.target.form);
        return;
      }

      const resultRadio = event.target.closest('input[name="result"]');
      if (resultRadio) {
        document.querySelectorAll('#matchEntryForm input[name="result"]').forEach(input => {
          input.setCustomValidity('');
        });
        return;
      }

      const deckRadio = event.target.closest('input[name="entryDeckIndex"]');
      if (!deckRadio) return;

      const index = Number(deckRadio.value);
      if (!getDecks_()[index]) return;
      selectDeck_(index);
    });

    document.addEventListener('keydown', event => {
      const tournamentNameInput = event.target.closest('[data-tournament-name-input]');
      if (tournamentNameInput && event.key === 'Enter') {
        event.preventDefault();
        const form = tournamentNameInput.closest('form');
        addTournamentName_(form, tournamentNameInput.value);
        tournamentNameInput.value = '';
        return;
      }

      const editInput = event.target.closest('[data-edit-opponent-add-input]');
      if (editInput && event.key === 'Enter') {
        event.preventDefault();
        const form = editInput.closest('[data-match-edit-form]');
        const race = editInput.dataset.editOpponentAddInput;
        addEditCustomOpponentDeck_(form, race, editInput.value);
        editInput.value = '';
        return;
      }
      const input = event.target.closest('[data-opponent-add-input]');
      if (input && event.key === 'Enter') {
        event.preventDefault();
        const race = input.dataset.opponentAddInput;
        addCustomOpponentDeck_(race, input.value);
        input.value = '';
        return;
      }

      const summaryDeckSelect = event.target.closest('[data-match-summary-deck-select]');
      if (summaryDeckSelect && !summaryDeckSelect.matches('button') && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openSummaryDeckSelectModal_(summaryDeckSelect);
        return;
      }

      if (event.key === 'Escape') {
        // 対戦デッキのモーダルを閉じ、入力画面に戻す。
        const top = document.querySelector('#matchOpponentDialog[open]');
        if (top) {
          event.preventDefault();
          top.close();
          return;
        }
        closeSummaryDeckSelectModal_();
      }

      const deckPeek = event.target.closest('[data-match-deck-peek-index], [data-match-summary-deck-peek-index]');
      if (!deckPeek || deckPeek.matches('button') || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      const deckIndex = deckPeek.dataset.matchDeckPeekIndex ?? deckPeek.dataset.matchSummaryDeckPeekIndex;
      showMatchDeckPeek_(Number(deckIndex), deckPeek);
    });

    document.addEventListener('click', event => {
      const overlay = document.getElementById('match-deckpeek-overlay');
      if (!overlay || overlay.style.display !== 'block') return;
      if (event.target.closest('#match-deckpeek-overlay')) return;
      if (event.target.closest('[data-match-deck-peek-index]')) return;
      if (event.target.closest('[data-match-summary-deck-peek-index]')) return;
      hideMatchDeckPeek_();
    });

    window.addEventListener('scroll', hideMatchDeckPeek_, { passive: true });
    window.addEventListener('resize', hideMatchDeckPeek_);
  }

  function showMatchTab_(tabName) {
    const next = tabName === 'settings' ? 'settings' : 'input';
    document.querySelectorAll('[data-match-tab]').forEach(button => {
      const active = button.dataset.matchTab === next;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-match-panel]').forEach(panel => {
      const active = panel.dataset.matchPanel === next;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });

    if (next === 'input') renderCurrentMatches_();
  }

  function renderHeaderAuth_() {
    const loggedIn = isLoggedIn_();
    document.querySelectorAll('.match-page-header-auth [data-auth-entry]').forEach(button => {
      button.style.display = loggedIn ? 'none' : '';
    });
    const settingsBtn = document.getElementById('match-account-settings-btn');
    if (settingsBtn) settingsBtn.style.display = loggedIn ? 'inline-flex' : 'none';
  }

  function chainReflectLoginUI_() {
    const prev = window.reflectLoginUI;
    let historyAccount = getHistoryAccountKey_();
    window.reflectLoginUI = function reflectLoginUIWithMatchResults() {
      if (typeof prev === 'function') prev.apply(this, arguments);
      const nextAccount = getHistoryAccountKey_();
      if (nextAccount !== historyAccount || !nextAccount) {
        historyAccount = nextAccount;
        loadMatchesRequestId_++;
        matchesLoadFailed_ = false;
        cachedMatches_ = [];
        matchesLoaded_ = false;
        matchesDirty_ = false;
        matchesLoading_ = false;
        editingMatchId_ = '';
      }
      renderDecks_();
      renderRecentMatches_();
      void refreshRecentMatches_();
      renderHeaderAuth_();
      if (isInputTabActive_()) renderCurrentMatches_();
      scheduleLoginRequiredPrompt_();
    };
  }

  function bindOpponentDialogClose_(dialog, button, afterClose) {
    dialog.querySelector('[data-match-opponent-close]')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      afterClose?.();
      if (button.offsetWidth) button.focus({ preventScroll: true });
    });
  }

  function initEditOpponentDialog_(form) {
    const button = form.querySelector('[data-edit-opponent-open]');
    const dialog = form.querySelector('[data-edit-opponent-dialog]');
    if (!button || !dialog) return;

    button.addEventListener('click', () => {
      if (dialog.open) return;
      renderEditOpponentPicker_(form);
      button.focus({ preventScroll: true });
      dialog.showModal();
    });
    bindOpponentDialogClose_(dialog, button);
  }

  // スマホでは既存の候補をモーダル内へ移し、フォームを押し下げない。
  function initOpponentDialog_() {
    const dialog = document.getElementById('matchOpponentDialog');
    const field = document.getElementById('matchOpponentField');
    const picker = document.getElementById('matchOpponentPicker');
    const button = document.getElementById('matchOpponentOpen');
    if (!dialog || !field || !picker || !button) return;

    button.addEventListener('click', () => {
      if (dialog.open || !isLoggedIn_()) return;
      const body = dialog.querySelector('.match-opponent-dialog-body');
      body.append(picker);
      dialog.showModal();
      body.scrollTop = 0;
    });
    bindOpponentDialogClose_(dialog, button, () => {
      field.append(picker);
      setOpponentTierPanel_(false);
    });
    matchMedia('(max-width: 768px)').addEventListener('change', () => {
      // 横幅を変えて対戦デッキ選択がページ内表示に戻った場合だけ閉じる。
      if (dialog.open && !button.getClientRects().length) dialog.close();
    });
  }

  function init_() {
    placeOpponentStats_();
    desktopOpponentLayout_.addEventListener('change', () => {
      placeOpponentStats_();
      void refreshRecentMatches_();
    });
    initOpponentDialog_();

    initEntryDeckDrag_();
    initEntryDeckArrows_();
    chainReflectLoginUI_();
    bindEvents_();
    renderOpponentLabel_();
    renderOpponentPicker_();
    const playedAt = document.getElementById('matchEntryPlayedAt');
    if (playedAt) playedAt.value = formatNow_();
    const entryForm = document.getElementById('matchEntryForm');
    renderTournamentGames_(entryForm);
    renderTournamentNameHistory_(entryForm);
    updateTournamentEntryMode_(entryForm);
    ensureHistoryActions_();
    renderDecks_();
    renderHeaderAuth_();
    renderCurrentMatches_();
    void refreshRecentMatches_();
    loadSummaryEnvironmentCatalog_().then(() => {
      if (isHistoryViewActive_()) renderCurrentMatches_();
    });
    scheduleLoginRequiredPrompt_();
  }

  window.addEventListener('saved-decks:data-replaced', () => {
    renderDecks_();
    if (isInputTabActive_()) renderCurrentMatches_();
  });
  window.addEventListener('saved-decks:status', () => {
    renderDecks_();
    if (isInputTabActive_()) renderCurrentMatches_();
  });
  window.addEventListener('account-owned-sync:ready', () => {
    renderDecks_();
    if (isInputTabActive_()) renderCurrentMatches_();
  });
  window.addEventListener('account-match-results:reset', () => {
    loadMatchesRequestId_++;
    matchesLoadFailed_ = false;
    cachedMatches_ = [];
    matchesLoaded_ = true;
    matchesDirty_ = false;
    matchesLoading_ = false;
    editingMatchId_ = '';
    renderCurrentMatches_();
  });
  window.SavedDeckStore?.onChange?.(() => {
    renderDecks_();
    if (isInputTabActive_()) renderCurrentMatches_();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init_, { once: true });
  } else {
    init_();
  }
})();
