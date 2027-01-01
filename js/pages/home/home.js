/* =========================
 * ホームページ用データ描画
     * home-data.json から更新履歴・イベント情報・便利機能を取得する
 * ========================= */
(function () {
    'use strict';

    const HOME_DATA_URL = './public/home-data.json';

    const FALLBACK_NEWS_ITEMS = [];
    const FALLBACK_EVENT_ITEMS = [];
    const FALLBACK_FEATURE_ITEMS = [];
    // シートの画像欄を優先し、未設定の行は機能ごとのサムネイルを使う。
    const HOME_FEATURE_THUMBNAILS = {
        4: 'posted-card', 5: 'card-zoom', 6: 'card-list',
        7: 'deck-editor', 8: 'user-tags', 9: 'collection', 10: 'calendar',
        11: 'deck-search', 12: 'campaign', 13: 'shortage',
    };
    const NEWS_CATEGORIES = ['すべて', 'サイト更新', '不具合修正', 'その他'];
    let currentEventItems_ = [];
    let visibleCalendarMonth_ = null;
    let desktopEventTab_ = 'ongoing';
    let desktopSelectedDayKey_ = '';
    let desktopSelectedItem_ = null;
    let homeMonthBandObserver_ = null;
    let modalEventTab_ = 'ongoing';
    let modalSelectedDayKey_ = '';
    let summaryEventTab_ = 'ongoing';
    let mobileEventTab_ = 'ongoing';

    function setupHomeAdPreview_() {
        const isLocal = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(location.hostname);
        if (!isLocal || navigator.standalone === true || !matchMedia('(display-mode: browser)').matches) return;
        const preview = document.querySelector('[data-home-ad-preview]');
        const position = new URLSearchParams(location.search).get('ad-preview') ?? 'after-events';
        if (!preview || !['after-events', 'after-hero'].includes(position)) return;
        preview.hidden = false;
    }

    function getInitialHomeData_() {
        const dataElement = document.getElementById('home-initial-data');
        if (!dataElement) {
            return {
                news: FALLBACK_NEWS_ITEMS,
                events: FALLBACK_EVENT_ITEMS,
                features: FALLBACK_FEATURE_ITEMS,
            };
        }

        try {
            const json = JSON.parse(dataElement.textContent || '{}');
            return {
                news: Array.isArray(json.news) ? json.news : FALLBACK_NEWS_ITEMS,
                events: Array.isArray(json.events) ? json.events : FALLBACK_EVENT_ITEMS,
                features: Array.isArray(json.features) ? json.features : FALLBACK_FEATURE_ITEMS,
            };
        } catch (error) {
            console.warn(error);
            return {
                news: FALLBACK_NEWS_ITEMS,
                events: FALLBACK_EVENT_ITEMS,
                features: FALLBACK_FEATURE_ITEMS,
            };
        }
    }

    function formatDate(dateText) {
        const date = parseDate_(dateText);
        if (!date) return dateText || '';

        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}.${month}.${day}`;
    }

    function parseDate_(dateText) {
        if (!dateText) return null;
        const normalized = String(dateText).trim();
        const date = new Date(
            /^\d{4}-\d{2}-\d{2}$/.test(normalized)
                ? `${normalized}T00:00:00`
                : normalized
        );
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function toDateKey_(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    function toMonthKey_(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        return `${year}-${month}`;
    }

    function addMonths_(date, amount) {
        return new Date(date.getFullYear(), date.getMonth() + amount, 1);
    }

    function getEventStartDate_(item) {
        return parseDate_(item?.startAt || item?.date);
    }

    function isMidnightDate_(date) {
        return date
            && date.getHours() === 0
            && date.getMinutes() === 0
            && date.getSeconds() === 0
            && date.getMilliseconds() === 0;
    }

    function getEventEndDate_(item) {
        const startDate = getEventStartDate_(item);
        const endDate = parseDate_(item?.endAt);
        if (!startDate || !endDate) return endDate;
        if (item?.endAt && endDate > startDate && isMidnightDate_(endDate)) {
            const displayEndDate = new Date(endDate);
            displayEndDate.setDate(displayEndDate.getDate() - 1);
            return displayEndDate;
        }
        return endDate;
    }

    function getToday_() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return today;
    }

    function isOngoingEvent_(entry, today) {
        if (!entry?.startDate || !entry?.endDate) return false;
        return entry.startDate <= today && today <= entry.endDate;
    }

    function isEndedEvent_(entry, today = getToday_()) {
        return Boolean(entry?.endDate && entry.endDate < today);
    }

    function isUpcomingWithinDays_(entry, today, days) {
        if (!entry?.startDate) return false;
        const limit = new Date(today);
        limit.setDate(limit.getDate() + days);
        return today < entry.startDate && entry.startDate <= limit;
    }

    function getEventTypeLabel_(item) {
        return item?.label || item?.type || 'イベント';
    }

    function formatMonthDay_(date) {
        if (!date || Number.isNaN(date.getTime())) return '';
        return `${date.getMonth() + 1}/${date.getDate()}`;
    }

    function formatMonthEventDateRange_(entry) {
        const startText = formatMonthDay_(entry?.startDate);
        if (!startText) return '';

        const endDate = entry?.endDate;
        if (!endDate || endDate <= entry.startDate) return startText;
        return `${startText}〜${formatMonthDay_(endDate)}`;
    }


    // 日付だけの項目に時刻を補わず、終了日の午前0時は前日の24:00と表示する。
    function getHomeEventSchedule_(entry) {
        const item = entry.item || {};
        const readClock = (field, dateTime) => {
            const time = String(field || '').trim();
            if (/^\d{1,2}:\d{2}$/.test(time)) return time;
            return String(dateTime || '').match(/[T ](\d{2}:\d{2})/)?.[1] || '';
        };
        const startDate = formatMonthDay_(entry.startDate);
        const endDate = formatMonthDay_(entry.endDate);
        const start = readClock(item.startTime, item.startAt);
        let end = readClock(item.endTime, item.endAt);
        if (end === '00:00' && !item.endTime && entry.endDate
            && toDateKey_(entry.endDate) !== toDateKey_(parseDate_(item.endAt) || entry.endDate)) end = '24:00';
        const from = [startDate, start].filter(Boolean).join(' ');
        const until = [endDate !== startDate && endDate, end].filter(Boolean).join(' ');
        const text = until ? from + '〜' + until : from + (start ? ' 開始' : '');
        return { text, start, end };
    }

    function getCalendarMonthTabLabels_(monthBase) {
        const target = monthBase || visibleCalendarMonth_ || getToday_();
        const today = getToday_();
        const isCurrentMonth = target.getFullYear() === today.getFullYear()
            && target.getMonth() === today.getMonth();
        const monthText = isCurrentMonth ? '今月' : `${target.getMonth() + 1}月`;

        return {
            month: monthText,
            tournament: `${monthText}の大会`,
        };
    }

    function compareEventEntries_(a, b) {
        const startDiff = (a.startDate || 0) - (b.startDate || 0);
        if (startDiff !== 0) return startDiff;

        const orderA = Number.isFinite(Number(a.item?.sortOrder)) ? Number(a.item.sortOrder) : 9999;
        const orderB = Number.isFinite(Number(b.item?.sortOrder)) ? Number(b.item.sortOrder) : 9999;
        if (orderA !== orderB) return orderA - orderB;

        return String(a.item?.title || '').localeCompare(String(b.item?.title || ''), 'ja');
    }

    function compareEventEntriesByEnd_(a, b) {
        const endDiff = (a.endDate || a.startDate || 0) - (b.endDate || b.startDate || 0);
        return endDiff || compareEventEntries_(a, b);
    }

    function getEventEntries_(items) {
        return (Array.isArray(items) ? items : [])
            .map((item) => ({
                item,
                startDate: getEventStartDate_(item),
                endDate: getEventEndDate_(item),
            }))
            .filter((entry) => entry.startDate);
    }

    function getMonthEvents_(entries, monthBase) {
        if (!monthBase) return [];
        const firstDate = new Date(monthBase.getFullYear(), monthBase.getMonth(), 1);
        const lastDate = new Date(monthBase.getFullYear(), monthBase.getMonth() + 1, 0);
        return entries
            .filter((entry) => {
                const end = entry.endDate && entry.endDate >= entry.startDate ? entry.endDate : entry.startDate;
                return entry.startDate <= lastDate && end >= firstDate;
            })
            .sort(compareEventEntries_);
    }

    function getMonthEventsForDisplay_(entries, monthBase, today = getToday_()) {
        return getMonthEvents_(entries, monthBase).sort((a, b) => {
            const aEnded = Boolean(a.endDate && a.endDate < today);
            const bEnded = Boolean(b.endDate && b.endDate < today);
            if (aEnded !== bEnded) return aEnded ? 1 : -1;
            return compareEventEntries_(a, b);
        });
    }

    function getOngoingEvents_(entries, today) {
        return entries
            .filter((entry) => isOngoingEvent_(entry, today))
            .sort(compareEventEntriesByEnd_);
    }

    function isSaleEvent_(entryOrItem) {
        const item = entryOrItem?.item || entryOrItem || {};
        const typeText = String(item.type || '').trim();
        const labelText = String(item.label || '').trim();
        return normalizeEventType_(typeText) === 'sale'
            || typeText.includes('販売')
            || labelText.includes('販売');
    }

    function getGeneralEventEntries_(entries) {
        return entries.filter((entry) => !isSaleEvent_(entry));
    }

    function getMonthSaleEvents_(entries, monthBase, today = getToday_()) {
        if (!monthBase) return [];
        const firstDate = new Date(monthBase.getFullYear(), monthBase.getMonth(), 1);
        const lastDate = new Date(monthBase.getFullYear(), monthBase.getMonth() + 1, 0);
        return entries
            .filter(isSaleEvent_)
            .filter((entry) => {
                const permanentStart = getPermanentSaleStartDate_(entry);
                if (permanentStart) return firstDate <= permanentStart && permanentStart <= lastDate;
                const end = entry.endDate && entry.endDate >= entry.startDate ? entry.endDate : entry.startDate;
                return entry.startDate <= lastDate && end >= firstDate;
            })
            .sort((a, b) => {
                const aEnded = Boolean(a.endDate && a.endDate < today);
                const bEnded = Boolean(b.endDate && b.endDate < today);
                if (aEnded !== bEnded) return aEnded ? 1 : -1;
                return compareEventEntries_(a, b);
            });
    }

    function getPermanentSaleStartDate_(entry) {
        const item = entry?.item || {};
        if (String(item.endAt || '').trim()) return null;
        return entry?.startDate || null;
    }

    function isPermanentSaleEntry_(entry) {
        return isSaleEvent_(entry) && Boolean(getPermanentSaleStartDate_(entry));
    }

    function getPermanentSaleEntries_(entries) {
        return entries.filter(isPermanentSaleEntry_).sort(compareEventEntries_);
    }

    function getLimitedSaleEntries_(entries) {
        return entries.filter((entry) => isSaleEvent_(entry) && !isPermanentSaleEntry_(entry));
    }

    function getOngoingSaleEvents_(entries, today = getToday_()) {
        return entries
            .filter(isSaleEvent_)
            .filter((entry) => {
                const permanentStart = getPermanentSaleStartDate_(entry);
                if (permanentStart) return toDateKey_(permanentStart) === toDateKey_(today);
                return isOngoingEvent_(entry, today);
            })
            .sort(compareEventEntriesByEnd_);
    }

    function getSaleEventsForContext_(entries, context, monthBase, today = getToday_()) {
        if (context === 'upcoming') return getUpcomingEvents_(entries.filter(isSaleEvent_), today, 7);
        if (context === 'month') return getMonthSaleEvents_(entries, monthBase || today, today);
        return getOngoingSaleEvents_(entries, today);
    }

    function getSaleEventsOnDate_(entries, dateKey) {
        const date = parseDate_(dateKey);
        if (!date) return [];
        return entries
            .filter(isSaleEvent_)
            .filter((entry) => {
                const permanentStart = getPermanentSaleStartDate_(entry);
                if (permanentStart) return toDateKey_(permanentStart) === toDateKey_(date);
                const end = entry.endDate && entry.endDate >= entry.startDate ? entry.endDate : entry.startDate;
                return toDateKey_(entry.startDate) <= dateKey && dateKey <= toDateKey_(end);
            })
            .sort(compareSaleLineupEntries_);
    }

    function isSaleEndCalendarDate_(entry, date) {
        if (!isSaleEvent_(entry) || isPermanentSaleEntry_(entry)) return false;
        if (!entry?.startDate || !entry?.endDate || entry.endDate <= entry.startDate) return false;
        return toDateKey_(entry.endDate) === toDateKey_(date);
    }

    function getCalendarEventLabel_(entry, date) {
        if (isSaleEndCalendarDate_(entry, date)) return '販売終了';
        return getEventTypeLabel_(entry?.item || entry);
    }

    function compareSaleLineupEntries_(a, b) {
        const aPermanent = Boolean(getPermanentSaleStartDate_(a));
        const bPermanent = Boolean(getPermanentSaleStartDate_(b));
        if (aPermanent !== bPermanent) return aPermanent ? -1 : 1;
        return compareEventEntriesByEnd_(a, b);
    }

    function formatSaleEventDateText_(entry) {
        if (getPermanentSaleStartDate_(entry)) {
            const startText = formatMonthDay_(entry?.startDate);
            return startText ? `${startText}開始` : '';
        }
        return formatMonthEventDateRange_(entry);
    }

    function shouldShowEventInCalendarDay_(entry, date) {
        if (!isSaleEvent_(entry)) return true;
        return toDateKey_(entry.startDate) === toDateKey_(date)
            || isSaleEndCalendarDate_(entry, date);
    }

    function getUpcomingEvents_(entries, today, days) {
        return entries
            .filter((entry) => isUpcomingWithinDays_(entry, today, days))
            .sort(compareEventEntries_);
    }

    function getEventsOnDate_(entries, dateKey) {
        const date = parseDate_(dateKey);
        if (!date) return [];
        return entries
            .filter((entry) => {
                const end = entry.endDate && entry.endDate >= entry.startDate ? entry.endDate : entry.startDate;
                return toDateKey_(entry.startDate) <= dateKey && dateKey <= toDateKey_(end)
                    && shouldShowEventInCalendarDay_(entry, date);
            })
            .sort(compareEventEntries_);
    }

    function isTournamentEvent_(entry) {
        const item = entry?.item || {};
        const normalizedType = normalizeEventType_(item.type);
        const label = getEventTypeLabel_(item);
        return normalizedType === 'tournament'
            || normalizedType === 'user'
            || String(item.type || '').includes('大会')
            || String(label || '').includes('大会');
    }

    function isTournamentItem_(item) {
        return isTournamentEvent_({ item });
    }

    function getTournamentTimeText_(item) {
        const startTime = String(item?.startTime || '').trim();
        const endTime = String(item?.endTime || '').trim();
        if (startTime && endTime) return `開催時間 ${startTime}〜${endTime}`;
        if (startTime) return `開催時間 ${startTime}〜`;
        return String(item?.time || '').trim();
    }

    function getMonthTournamentEvents_(entries, monthBase) {
        return getMonthEvents_(entries, monthBase).filter(isTournamentEvent_);
    }

    function getActiveMonthTournamentEvents_(entries, monthBase, today = getToday_()) {
        return getMonthTournamentEvents_(entries, monthBase)
            .filter((entry) => !isEndedEvent_(entry, today));
    }

    function addTournamentTabBadge_(button, key, entries, monthBase) {
        if (key !== 'tournament') return;

        const count = getActiveMonthTournamentEvents_(entries, monthBase).length;
        if (!count) return;

        const label = button.textContent;
        button.classList.add('has-events');
        button.append(createTextElement('span', String(count), 'home-event-tab-badge'));
        button.setAttribute('aria-label', `${label}、${count}件掲載`);
    }

    function formatUpcomingMobileDate_(entry) {
        const startText = formatMonthDay_(entry?.startDate);
        if (!startText) return '';

        const endDate = entry?.endDate;
        if (endDate && entry.startDate && endDate > entry.startDate) {
            return `${startText}開始`;
        }

        return startText;
    }

    function formatEventRange_(item) {
        const start = item?.startAt || item?.date || '';
        const end = item?.endAt || '';
        if (!end || end === start) return formatDate(start);
        const startDate = getEventStartDate_(item);
        const endDate = getEventEndDate_(item);
        if (!startDate) return formatDate(start);
        if (!endDate || toDateKey_(endDate) === toDateKey_(startDate)) return formatDate(toDateKey_(startDate));
        return `${formatDate(toDateKey_(startDate))} ～ ${formatDate(toDateKey_(endDate))}`;
    }

    function getEventSummaryId_(dateKey, index, prefix = 'home-event-summary') {
        return `${prefix}-${dateKey}-${index}`;
    }

    function getDefaultEventMonthBase_() {
        return getToday_();
    }

    function compareCalendarDayEvents_(a, b) {
        const startDiff = b.startDate - a.startDate;
        if (startDiff !== 0) return startDiff;

        const orderA = Number.isFinite(Number(a.item?.sortOrder)) ? Number(a.item.sortOrder) : 9999;
        const orderB = Number.isFinite(Number(b.item?.sortOrder)) ? Number(b.item.sortOrder) : 9999;
        if (orderA !== orderB) return orderA - orderB;

        return String(a.item?.title || '').localeCompare(String(b.item?.title || ''), 'ja');
    }

    function createTextElement(tagName, text, className) {
        const element = document.createElement(tagName);
        if (className) element.className = className;
        element.textContent = text || '';
        return element;
    }

    function normalizeNewsCategory_(category) {
        const key = String(category || '').trim();

        const map = {
            'サイト更新': 'site',
            '不具合修正': 'bugfix',
            'その他': 'other',
        };

        return map[key] || 'other';
    }

    function getNewsCategoryClass_(category) {
        return `home-news-category--${normalizeNewsCategory_(category)}`;
    }

    function createNewsItem_(item) {
        const article = document.createElement('article');
        article.className = 'home-list-item home-news-item';

        const time = createTextElement('time', formatDate(item.date));
        time.dateTime = item.date || '';
        const category = item.category || 'その他';
        const meta = document.createElement('div');
        meta.className = 'home-news-meta';
        meta.append(time, createTextElement('span', category, `home-news-category ${getNewsCategoryClass_(category)}`));

        const body = document.createElement('div');
        body.className = 'home-news-body';
        body.append(createTextElement('h3', item.title || '更新履歴'));

        const description = String(item.description || '').trim();
        const note = String(item.note || '').trim();
        if (description) body.append(createTextElement('p', description, 'home-news-copy'));

        let linkUrl = null;
        try {
            const url = String(item.url || '').trim();
            const parsed = url && new URL(url, document.baseURI);
            if (parsed && ['http:', 'https:'].includes(parsed.protocol)) linkUrl = parsed;
        } catch (_) {
            // 無効なリンクは表示しない。
        }

        if ((description && note && note !== description) || linkUrl) {
            const detail = document.createElement('details');
            detail.className = 'home-news-detail';
            detail.append(createTextElement('summary', '詳細を見る'));
            if (description && note && note !== description) detail.append(createTextElement('p', note, 'home-news-copy'));
            if (linkUrl) {
                const link = createTextElement('a', '関連ページを見る');
                link.href = linkUrl.href;
                if (linkUrl.origin !== location.origin) {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
                detail.append(link);
            }
            body.append(detail);
        } else if (!description && note) {
            body.append(createTextElement('p', note, 'home-news-copy'));
        }

        article.append(meta, body);
        return article;
    }

    function renderNews(items) {
        const list = document.querySelector('[data-home-news-list]');
        if (!list) return;

        // 同日の更新はデータ上の並び順を維持する。
        const news = (Array.isArray(items) ? items.filter(Boolean) : [])
            .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        list.replaceChildren(...(news.length
            ? news.slice(0, 3).map(createNewsItem_)
            : [createEmptyItem_('現在表示できる更新履歴はありません。')]));

        const archive = document.querySelector('[data-home-news-archive]');
        if (!archive) return;

        const past = news.slice(3);
        archive.hidden = past.length === 0;
        if (archive.hidden) return;

        archive.querySelector('[data-home-news-archive-toggle]').textContent =
            `過去の更新履歴（${past.length}件）`;
        const filter = archive.querySelector('[data-home-news-archive-filter]');
        const archiveList = archive.querySelector('[data-home-news-archive-list]');
        function showCategory(category) {
            const selected = category === 'すべて' ? past : past.filter((item) =>
                normalizeNewsCategory_(item.category) === normalizeNewsCategory_(category));
            archiveList.replaceChildren(...(selected.length
                ? selected.map(createNewsItem_)
                : [createEmptyItem_('該当する更新履歴はありません。')]));
            filter.querySelectorAll('button').forEach((button) =>
                button.setAttribute('aria-pressed', String(button.textContent === category)));
        }
        filter.replaceChildren(...NEWS_CATEGORIES.map((category) => {
            const categoryClass = category === 'すべて' ? 'home-news-category--all' : getNewsCategoryClass_(category);
            const button = createTextElement('button', category, `home-news-category ${categoryClass}`);
            button.type = 'button';
            button.addEventListener('click', () => showCategory(category));
            return button;
        }));
        showCategory('すべて');
    }

    function renderFeatures(items) {
        const featureItems = Array.isArray(items) ? items : [];
        const list = document.querySelector('[data-home-feature-list]');
        if (!list) return;
        const stage = list.closest('.home-feature-stage') || list.parentElement;

        if (list.__homeFeatureScroller) {
            list.__homeFeatureScroller.stop();
            list.__homeFeatureScroller = null;
        }
        stage?.querySelectorAll('.home-feature-nav').forEach((button) => button.remove());

        if (featureItems.length === 0) {
            list.replaceChildren(createEmptyFeatureItem_('現在表示できる機能紹介はありません。'));
            return;
        }

        const limit = Number(list.dataset.homeFeatureLimit || 0);
        const visibleItems = Number.isFinite(limit) && limit > 0 ? featureItems.slice(0, limit) : featureItems;

        const cards = visibleItems.map((item) => {
            const article = document.createElement('article');
            article.className = 'home-feature-card';
            let url = String(item?.url || '').trim();
            if (url === 'index.html' && Number(item?.id) === 6) url = 'cards.html';
            if (url === 'index.html' && Number(item?.id) === 10) url = '#events';

            const imageUrl = getFeatureImageUrl_(item);
            if (imageUrl) {
                const imageWrap = document.createElement(url ? 'a' : 'div');
                imageWrap.className = 'home-feature-card__image';
                if (url) {
                    imageWrap.href = url;
                    imageWrap.setAttribute('aria-label', `${item?.title || '便利機能'}へ移動`);
                }

                const image = document.createElement('img');
                image.src = imageUrl;
                image.alt = item?.title || '';
                image.loading = 'lazy';
                image.decoding = 'async';
                imageWrap.append(image);
                article.append(imageWrap);
            }

            const body = document.createElement('div');
            body.className = 'home-feature-card__body';
            body.append(
                createTextElement('h3', item?.title || '便利機能'),
                createTextElement('p', item?.description || '')
            );
            article.append(body);

            return article;
        });

        const track = document.createElement('div');
        track.className = 'home-feature-track';
        track.append(...cards);

        const prevButton = createTextElement('button', '←', 'home-feature-nav home-feature-nav--prev');
        prevButton.type = 'button';
        prevButton.setAttribute('aria-label', '前の便利機能を見る');

        const nextButton = createTextElement('button', '→', 'home-feature-nav home-feature-nav--next');
        nextButton.type = 'button';
        nextButton.setAttribute('aria-label', '次の便利機能を見る');

        if (cards.length > 3) {
            const clones = cards.map((card) => {
                const clone = card.cloneNode(true);
                clone.setAttribute('aria-hidden', 'true');
                clone.querySelectorAll('a, button, input, select, textarea').forEach((element) => {
                    element.tabIndex = -1;
                });
                return clone;
            });
            track.append(...clones);
            list.classList.add('is-slide');
        } else {
            list.classList.remove('is-slide');
        }

        list.replaceChildren(track);
        stage?.append(prevButton, nextButton);
        setupFeatureScroller_(list, track, cards.length > 3, prevButton, nextButton);
    }

    function setupFeatureScroller_(list, track, enabled, prevButton, nextButton) {
        if (list.__homeFeatureScroller) {
            list.__homeFeatureScroller.stop();
            list.__homeFeatureScroller = null;
        }

        if (!enabled || !track) {
            if (prevButton) prevButton.hidden = true;
            if (nextButton) nextButton.hidden = true;
            return;
        }

        if (prevButton) prevButton.hidden = false;
        if (nextButton) nextButton.hidden = false;

        list.scrollLeft = 0;
        let timerId = 0;
        let isPaused = false;
        const isReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const autoSlideInterval = 7000;

        const getStepWidth = () => {
            const firstCard = track.querySelector('.home-feature-card');
            if (!firstCard) return list.clientWidth;

            const style = window.getComputedStyle(track);
            const gap = Number.parseFloat(style.columnGap || style.gap || '0') || 0;
            return firstCard.getBoundingClientRect().width + gap;
        };

        const getResetPosition = () => {
            const originalCards = Array.from(track.querySelectorAll('.home-feature-card:not([aria-hidden="true"])'));
            const firstCard = originalCards[0];
            const lastCard = originalCards[originalCards.length - 1];
            if (!firstCard || !lastCard) return track.scrollWidth / 2;

            const style = window.getComputedStyle(track);
            const gap = Number.parseFloat(style.columnGap || style.gap || '0') || 0;
            return (lastCard.offsetLeft + lastCard.offsetWidth + gap) - firstCard.offsetLeft;
        };

        const scrollByFeatureCard = (direction) => {
            const resetAt = getResetPosition();
            const stepWidth = getStepWidth();
            let nextLeft = list.scrollLeft + (stepWidth * direction);

            if (resetAt > 0 && nextLeft >= resetAt) {
                nextLeft = 0;
            } else if (nextLeft < 0) {
                nextLeft = Math.max(0, resetAt - stepWidth);
            }

            list.scrollTo({ left: nextLeft, behavior: isReducedMotion ? 'auto' : 'smooth' });
        };

        const slideNext = () => {
            if (isPaused) return;
            scrollByFeatureCard(1);
        };

        const pause = () => {
            isPaused = true;
        };
        const resume = () => {
            isPaused = false;
        };
        const handlePrevClick = () => scrollByFeatureCard(-1);
        const handleNextClick = () => scrollByFeatureCard(1);

        list.addEventListener('mouseenter', pause);
        list.addEventListener('mouseleave', resume);
        list.addEventListener('focusin', pause);
        list.addEventListener('focusout', resume);
        prevButton?.addEventListener('click', handlePrevClick);
        nextButton?.addEventListener('click', handleNextClick);

        if (!isReducedMotion) {
            timerId = window.setInterval(slideNext, autoSlideInterval);
        }

        list.__homeFeatureScroller = {
            stop() {
                if (timerId) window.clearInterval(timerId);
                list.removeEventListener('mouseenter', pause);
                list.removeEventListener('mouseleave', resume);
                list.removeEventListener('focusin', pause);
                list.removeEventListener('focusout', resume);
                prevButton?.removeEventListener('click', handlePrevClick);
                nextButton?.removeEventListener('click', handleNextClick);
            },
        };
    }

    function getFeatureImageUrl_(item) {
        const image = String(item?.image || '').trim();
        if (image) return image;
        if (Number(item?.id) === 3) return 'img/home-features/mulligan.jpg';
        if (Number(item?.id) === 14) return 'img/home-features/lethal.jpg';
        const thumbnail = HOME_FEATURE_THUMBNAILS[Number(item?.id)];
        if (thumbnail) return 'img/home-features/' + thumbnail + '.svg';

        const url = String(item?.url || '').trim();
        if (url.includes('deckmaker')) return 'img/page-previews/deckmakerOGP.webp';
        if (url.includes('deck-post')) return 'img/page-previews/deck-postOGP.webp';
        if (url.includes('cards')) return 'img/page-previews/cardOGP.webp';
        if (url.includes('tier')) return 'img/page-previews/ogp.png';
        return 'img/ogp/homeOGP.png';
    }


    // =========================
    // 月間表示のイベント帯
    // =========================
    function buildHomeMonthBands_(entries, firstDate, lastDate, todayKey, weekdayLabels) {
        const grid = document.createElement('div');
        grid.className = 'home-month-bands';
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', '月間イベントカレンダー');

        const head = document.createElement('div');
        head.className = 'home-month-bands__head';
        weekdayLabels.forEach((label) => head.append(createTextElement('span', label)));
        grid.append(head);

        const previousLane = new Map();
        const firstKey = toDateKey_(firstDate);
        const lastKey = toDateKey_(lastDate);
        const pendingLabels = [];

        // 同じ週の連続した日を一つにまとめ、月外・週外に続く方向を記録する。
        for (let offset = -firstDate.getDay(); offset < lastDate.getDate(); offset += 7) {
            const week = document.createElement('div');
            week.className = 'home-month-bands__week';
            const dates = Array.from({ length: 7 }, (_, index) => addCalendarDays_(firstDate, offset + index));
            const keys = dates.map(toDateKey_);
            const lists = keys.map((key) => {
                if (key < firstKey || key > lastKey) return [];
                return getEventsOnDate_(entries, key).filter((entry) => !isSaleEvent_(entry));
            });
            const segments = [];

            lists.forEach((onDay, column) => {
                onDay.forEach((entry) => {
                    const previous = segments.find((segment) => segment.entry === entry && segment.to === column - 1);
                    if (previous) previous.to = column;
                    else segments.push({ entry, from: column, to: column });
                });
            });

            // 月間カレンダーは期間の帯を優先し、二段まで表示する。
            const isPeriod = ({ entry }) => entry.endDate
                && toDateKey_(entry.startDate) < toDateKey_(entry.endDate);
            segments.sort((a, b) => {
                const priority = (segment) => isPeriod(segment) ? 0 : isTournamentEvent_(segment.entry) ? 1 : isSaleEvent_(segment.entry) ? 3 : 2;
                return priority(a) - priority(b) || a.from - b.from
                    || (previousLane.get(a.entry) ?? Infinity) - (previousLane.get(b.entry) ?? Infinity)
                    || b.to - a.to;
            });

            const occupied = [];
            const placed = Array(7).fill(0);
            const dayNodes = Array(7).fill(null);
            const nextLane = new Map();
            const layers = [];

            function open_(key, item = null) {
                renderDesktopSelectedDayEvents_(key, item);
                grid.querySelectorAll('[data-month-day]').forEach((button) => {
                    button.classList.toggle('is-selected', button.dataset.monthDay === key);
                });
                // スマホはモーダルで詳細を開くため、カレンダーからスクロールしない。
            }

            dates.forEach((date, column) => {
                const key = keys[column];
                const blank = key < firstKey || key > lastKey;
                const background = document.createElement('div');
                background.className = 'home-month-bands__cell';
                background.classList.toggle('is-blank', blank);
                background.style.gridColumn = String(column + 1);
                week.append(background);
                if (blank) return;

                const onDay = lists[column];
                const number = createTextElement(onDay.length ? 'button' : 'span', '', 'home-month-bands__day');
                number.append(createTextElement('span', String(date.getDate()), 'home-month-bands__day-number'));
                dayNodes[column] = number;
                number.style.gridColumn = String(column + 1);
                number.classList.toggle('is-today', key === todayKey);
                number.classList.toggle('is-selected', key === desktopSelectedDayKey_);
                if (onDay.length) {
                    number.type = 'button';
                    number.dataset.monthDay = key;
                    number.setAttribute('aria-label', formatDate(key) + 'のイベント（' + onDay.length + '件）');
                    number.addEventListener('click', () => open_(key));
                }
                week.append(number);
            });

            segments.forEach((segment) => {
                const { entry, from, to } = segment;
                const fits = (cells) => !cells.slice(from, to + 1).some(Boolean);
                const preferred = previousLane.get(entry);
                let lane = occupied[preferred] && fits(occupied[preferred]) ? preferred : occupied.findIndex(fits);
                if (lane < 0) {
                    if (occupied.length >= 2) return;
                    lane = occupied.length;
                    occupied.push(Array(7).fill(false));
                }
                const cells = occupied[lane];
                if (isPeriod(segment)) nextLane.set(entry, lane);
                for (let index = from; index <= to; index += 1) {
                    cells[index] = true;
                    placed[index] += 1;
                }

                const title = entry.item.title || 'イベント';
                const schedule = getHomeEventSchedule_(entry);
                const startKey = toDateKey_(entry.startDate);
                const endKey = entry.endDate ? toDateKey_(entry.endDate) : startKey;
                const before = startKey < keys[from];
                const after = endKey > keys[to];
                const single = from === to && !before && !after;
                const type = normalizeEventType_(entry.item.type);
                const band = document.createElement('button');
                band.className = 'home-month-bands__event home-label--' + type;
                band.type = 'button';
                band.classList.toggle('is-single', single);
                band.classList.toggle('continues-before', before);
                band.classList.toggle('continues-after', after);
                band.style.gridColumn = (from + 1) + ' / ' + (to + 2);
                band.style.gridRow = String(lane + 2);
                band.title = title + '（' + schedule.text + '）';
                band.setAttribute('aria-label', band.title);
                const clock = keys[from] === startKey ? schedule.start : '';
                const label = single && clock ? clock + ' ' + title : title;
                const exactLabel = createTextElement('span', label, 'home-month-bands__name');
                const shortLabel = createTextElement('span', title, 'home-month-bands__short');
                const labelTag = getCalendarEventLabel_(entry, dates[from]);
                const tagLabel = createTextElement('span', labelTag, 'home-month-bands__tag');
                band.append(exactLabel, shortLabel, tagLabel);
                band.addEventListener('click', () => open_(keys[from], entry.item));
                layers.push(band);
                pendingLabels.push({ band, exactLabel, shortLabel, tagLabel });
            });

            week.style.setProperty('--month-lanes', 2);
            previousLane.clear();
            nextLane.forEach((lane, entry) => previousLane.set(entry, lane));
            week.append(...layers);
            // 日付と隠れた件数を同じボタンに置き、別の段を使わない。
            lists.forEach((onDay, column) => {
                const hiddenCount = onDay.length - placed[column];
                const dayNode = dayNodes[column];
                if (hiddenCount < 1 || !dayNode) return;
                const more = createTextElement('span', '+' + hiddenCount, 'home-month-bands__more');
                more.setAttribute('aria-hidden', 'true');
                dayNode.append(more);
                dayNode.setAttribute('aria-label', formatDate(keys[column]) + 'のイベント（' + onDay.length + '件、ほか' + hiddenCount + '件）');
            });
            grid.append(week);
        }

        // 文字が収まるか実際の幅で測り、収まらない帯には省略記号ではなく印を出す。
        const measure = () => {
            pendingLabels.forEach(({ band, exactLabel, shortLabel, tagLabel }) => {
                const room = band.clientWidth - 12
                    - (band.classList.contains('continues-before') ? 10 : 0)
                    - (band.classList.contains('continues-after') ? 10 : 0);
                band.classList.toggle('has-room', room >= exactLabel.offsetWidth);
                band.classList.toggle('has-short-room', room >= shortLabel.offsetWidth);
                band.classList.toggle('has-tag-room', Boolean(tagLabel.textContent) && room >= tagLabel.offsetWidth);
            });
        };
        homeMonthBandObserver_?.disconnect();
        homeMonthBandObserver_ = new ResizeObserver(measure);
        homeMonthBandObserver_.observe(grid);
        requestAnimationFrame(measure);
        return grid;
    }

    function buildEventCalendarTable_(items, options = {}) {
        const targetPrefix = options.targetPrefix || 'home-event-summary';
        const eventItems = (Array.isArray(items) ? items : [])
            .map((item) => ({
                item,
                startDate: getEventStartDate_(item),
                endDate: getEventEndDate_(item),
            }))
            .filter((entry) => entry.startDate);

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const monthBase = options.monthBase || visibleCalendarMonth_ || getDefaultEventMonthBase_(eventItems);
        visibleCalendarMonth_ = new Date(monthBase.getFullYear(), monthBase.getMonth(), 1);

        const year = monthBase.getFullYear();
        const month = monthBase.getMonth();
        const firstDate = new Date(year, month, 1);
        const lastDate = new Date(year, month + 1, 0);
        const todayKey = toDateKey_(today);
        const weekdayLabels = ['日', '月', '火', '水', '木', '金', '土'];
        const monthEvents = eventItems
            .filter((entry) => {
                const end = entry.endDate && entry.endDate >= entry.startDate ? entry.endDate : entry.startDate;
                return entry.startDate <= lastDate && end >= firstDate;
            })
            .sort((a, b) => a.startDate - b.startDate);
        const eventSummaryIdByItem = new Map();
        monthEvents.forEach((entry, index) => {
            eventSummaryIdByItem.set(entry.item, getEventSummaryId_(toDateKey_(entry.startDate), index, targetPrefix));
        });

        if (options.useMonthBands) {
            return {
                table: buildHomeMonthBands_(eventItems, firstDate, lastDate, todayKey, weekdayLabels),
                monthBase: visibleCalendarMonth_,
                monthLabel: year + '年' + (month + 1) + '月',
            };
        }

        const byDate = new Map();
        eventItems.forEach((entry) => {
            const start = new Date(entry.startDate);
            const end = entry.endDate && entry.endDate >= start ? entry.endDate : start;

            for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
                if (cursor.getFullYear() !== year || cursor.getMonth() !== month) continue;
                if (!shouldShowEventInCalendarDay_(entry, cursor)) continue;
                const key = toDateKey_(cursor);
                if (!byDate.has(key)) byDate.set(key, []);
                byDate.get(key).push(entry);
            }
        });

        const table = document.createElement('table');
        table.className = 'home-event-calendar__table';
        const showNames = Boolean(document.querySelector('[data-home-month-calendar]'));
        table.classList.toggle('home-event-calendar--named', showNames);

        const caption = document.createElement('caption');
        caption.textContent = `${year}年${month + 1}月`;

        const thead = document.createElement('thead');
        const headRow = document.createElement('tr');
        weekdayLabels.forEach((label) => {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = label;
            headRow.append(th);
        });
        thead.append(headRow);

        const tbody = document.createElement('tbody');
        let day = 1;

        for (let rowIndex = 0; rowIndex < 6; rowIndex += 1) {
            const row = document.createElement('tr');

            for (let weekIndex = 0; weekIndex < 7; weekIndex += 1) {
                const cell = document.createElement('td');
                const isBlank = (rowIndex === 0 && weekIndex < firstDate.getDay()) || day > lastDate.getDate();

                if (isBlank) {
                    cell.className = 'home-event-calendar__blank';
                    row.append(cell);
                    continue;
                }

                const date = new Date(year, month, day);
                const key = toDateKey_(date);
                const dayEntries = (byDate.get(key) || [])
                    .slice()
                    .sort(compareCalendarDayEvents_);
                cell.className = 'home-event-calendar__day';
                cell.dataset.eventDateKey = key;
                if (key === todayKey) cell.classList.add('is-today');
                if (dayEntries.length) cell.classList.add('has-event');
                if (dayEntries.length) {
                    cell.title = dayEntries
                        .map((entry) => showNames
                            ? (entry.item?.title || 'イベント') + '（' + getHomeEventSchedule_(entry).text + '）'
                            : getCalendarEventLabel_(entry, date) + '：' + (entry.item?.title || ''))
                        .join('\n');
                    cell.tabIndex = 0;
                    cell.setAttribute('role', 'button');
                    cell.setAttribute('aria-label', `${formatDate(key)}のイベント一覧へ移動`);
                    cell.dataset.eventSummaryTargets = dayEntries
                        .map((entry) => eventSummaryIdByItem.get(entry.item))
                        .filter(Boolean)
                        .join(',');
                }

                const dayNumber = createTextElement('span', String(day), 'home-event-calendar__date');
                const eventList = document.createElement('div');
                eventList.className = 'home-event-calendar__events';

                dayEntries.slice(0, 4).forEach((entry) => {
                    const item = entry.item;
                    const label = getCalendarEventLabel_(entry, date);
                    const schedule = showNames ? getHomeEventSchedule_(entry) : null;
                    const startTime = schedule?.start && toDateKey_(entry.startDate) === key ? schedule.start : '';
                    const endTime = schedule?.end && entry.endDate && toDateKey_(entry.endDate) === key ? schedule.end : '';
                    const time = startTime || (endTime ? endTime + 'まで' : '');
                    const caption = showNames ? [time, item.title || label].filter(Boolean).join(' ') : label;
                    const event = createTextElement('span', caption, 'home-event-calendar__event home-label--' + normalizeEventType_(item.type));
                    event.title = label + '：' + (item.title || '') + (schedule ? '（' + schedule.text + '）' : '');
                    eventList.append(event);
                });

                if (dayEntries.length > 4) {
                    eventList.append(createTextElement('span', `+${dayEntries.length - 4}`, 'home-event-calendar__more'));
                }

                cell.append(dayNumber, eventList);
                row.append(cell);
                day += 1;
            }

            tbody.append(row);
            if (day > lastDate.getDate()) break;
        }

        table.append(caption, thead, tbody);
        return {
            table,
            monthLabel: caption.textContent,
            monthBase: visibleCalendarMonth_,
            eventCount: monthEvents.length,
            events: monthEvents.map((entry, index) => ({
                item: entry.item,
                id: getEventSummaryId_(toDateKey_(entry.startDate), index, targetPrefix),
            })),
        };
    }

    function getSummaryTabEntries_(items, calendar) {
        const entries = getEventEntries_(items);
        const today = getToday_();
        const monthBase = calendar?.monthBase || visibleCalendarMonth_ || today;
        let tabEntries = [];

        if (summaryEventTab_ === 'upcoming') {
            tabEntries = getUpcomingEvents_(getGeneralEventEntries_(entries), today, 7);
        } else if (summaryEventTab_ === 'tournament') {
            tabEntries = getMonthTournamentEvents_(entries, monthBase);
        } else if (summaryEventTab_ === 'month') {
            const eventIdByItem = new Map(
                (Array.isArray(calendar?.events) ? calendar.events : [])
                    .map((entry) => [entry.item, entry.id])
            );
            return getMonthEventsForDisplay_(getGeneralEventEntries_(entries), monthBase, today).map((entry, index) => ({
                item: entry.item,
                startDate: entry.startDate,
                endDate: entry.endDate,
                id: eventIdByItem.get(entry.item)
                    || getEventSummaryId_(toDateKey_(entry.startDate), index, 'home-event-summary-month'),
            }));
        } else {
            tabEntries = getOngoingEvents_(getGeneralEventEntries_(entries), today);
        }

        return tabEntries.map((entry, index) => ({
            item: entry.item,
            id: getEventSummaryId_(toDateKey_(entry.startDate), index, `home-event-summary-${summaryEventTab_}`),
        }));
    }

    function getSummaryEmptyText_(calendar) {
        if (summaryEventTab_ === 'upcoming') return '今後７日間に開始するイベントはありません。';
        if (summaryEventTab_ === 'tournament') {
            return `${getCalendarMonthTabLabels_(calendar?.monthBase).tournament}はまだありません。`;
        }
        if (summaryEventTab_ === 'month') return 'この月のイベントはありません。';
        return '現在開催中のイベントはありません。';
    }

    function setSummaryEventTab_(tabName) {
        summaryEventTab_ = tabName || 'ongoing';
        renderEvents(currentEventItems_);
    }

    function buildSummaryEventTabs_(calendar) {
        const tabs = document.createElement('div');
        tabs.className = 'home-event-desktop-tabs home-event-modal-tabs home-event-calendar-summary__tabs';
        const monthLabels = getCalendarMonthTabLabels_(calendar?.monthBase);
        const entries = getEventEntries_(currentEventItems_);
        [
            ['ongoing', '開催中'],
            ['upcoming', '今後７日間'],
            ['month', monthLabels.month],
            ['tournament', monthLabels.tournament],
        ].forEach(([key, labelText]) => {
            const button = createTextElement('button', labelText, 'home-event-desktop-tab');
            button.type = 'button';
            button.classList.toggle('is-active', summaryEventTab_ === key);
            button.setAttribute('aria-pressed', String(summaryEventTab_ === key));
            addTournamentTabBadge_(button, key, entries, calendar?.monthBase || getToday_());
            button.addEventListener('click', () => setSummaryEventTab_(key));
            tabs.append(button);
        });

        return tabs;
    }

    function buildEventCalendarSummary_(items, calendar) {
        const summary = document.createElement('div');
        summary.className = 'home-event-calendar-summary';
        const entries = getSummaryTabEntries_(items, calendar);
        const summaryAllSaleEntries = ['ongoing', 'upcoming', 'month'].includes(summaryEventTab_)
            ? getSaleEventsForContext_(
                getEventEntries_(items),
                summaryEventTab_,
                calendar?.monthBase || visibleCalendarMonth_ || getToday_(),
                getToday_()
            )
            : [];
        const summaryPermanentSaleEntries = getPermanentSaleEntries_(summaryAllSaleEntries);
        const summarySaleEntries = getLimitedSaleEntries_(summaryAllSaleEntries);

        const title = createTextElement('h4', 'イベント一覧');
        summary.append(title, buildSummaryEventTabs_(calendar));

        if (!entries.length && !summarySaleEntries.length) {
            summary.append(createTextElement('p', getSummaryEmptyText_(calendar), 'home-event-calendar-summary__empty'));
            return summary;
        }

        const list = document.createElement('div');
        list.className = 'home-event-calendar-summary__list';

        const isAppMonthList = document.body.classList.contains('is-pwa-standalone')
            && summaryEventTab_ === 'month';
        const visibleEntries = isAppMonthList ? entries.slice(0, 5) : entries;

        const appendEntries = (targetEntries) => targetEntries.forEach((entry) => {
            const item = entry.item;
            const type = normalizeEventType_(item.type);
            const isEnded = Boolean(
                (summaryEventTab_ === 'month' || summaryEventTab_ === 'tournament')
                && isEndedEvent_(entry)
            );
            const row = createEventCardRoot_(item, `home-event-calendar-summary__item home-event-mobile-card--${type}`);
            row.classList.toggle('is-ended', isEnded);
            row.id = entry.id;
            if (!item.url) row.tabIndex = -1;

            const meta = document.createElement('div');
            meta.className = 'home-event-calendar-summary__meta';
            meta.append(
                createTextElement('time', isSaleEvent_(entry) ? formatSaleEventDateText_(entry) : formatEventRange_(item)),
                createTextElement('span', getEventTypeLabel_(item), `home-label home-label--${normalizeEventType_(item.type)}`)
            );
            if (isEnded) {
                meta.append(createTextElement('span', '終了', 'home-event-ended-label'));
            }

            const body = document.createElement('div');
            body.className = 'home-event-calendar-summary__body';
            body.append(
                createTextElement('strong', item.title || ''),
                createTextElement('p', item.description || '')
            );
            appendEventLinkAction_(body, item);

            applyEventBackground_(row, item, 'has-summary-image', '--home-event-summary-image');
            row.append(meta, body);
            list.append(row);
        });

        appendEntries(visibleEntries);
        if (!entries.length) {
            list.append(createTextElement('p', getSummaryEmptyText_(calendar), 'home-event-desktop-empty'));
        }

        if (isAppMonthList && entries.length > visibleEntries.length) {
            const remainingEntries = entries.slice(visibleEntries.length);
            const button = createTextElement(
                'button',
                `さらに表示（残り${remainingEntries.length}件）`,
                'home-event-show-more'
            );
            button.type = 'button';
            button.addEventListener('click', () => {
                button.remove();
                appendEntries(remainingEntries);
            });
            list.append(button);
        }

        appendEntries(summaryPermanentSaleEntries);

        if (summarySaleEntries.length) {
            const saleButton = createTextElement(
                'button',
                `販売ラインナップ（${summarySaleEntries.length}件）`,
                'home-event-show-more home-event-sale-toggle'
            );
            const saleNodes = [];
            saleButton.type = 'button';
            saleButton.setAttribute('aria-expanded', 'false');
            saleButton.addEventListener('click', () => {
                const isExpanded = saleButton.getAttribute('aria-expanded') === 'true';
                if (isExpanded) {
                    saleNodes.splice(0).forEach((node) => node.remove());
                    saleButton.textContent = `販売ラインナップ（${summarySaleEntries.length}件）`;
                    saleButton.setAttribute('aria-expanded', 'false');
                    return;
                }
                summarySaleEntries.slice().sort(compareSaleLineupEntries_).forEach((entry) => {
                    const beforeLength = list.children.length;
                    appendEntries([entry]);
                    const node = list.children[beforeLength];
                    if (node) saleNodes.push(node);
                });
                saleButton.textContent = '販売ラインナップを閉じる';
                saleButton.setAttribute('aria-expanded', 'true');
            });
            list.append(saleButton);
        }

        summary.append(list);
        return summary;
    }

    function buildEventCalendarControls_(calendar, onMove, onToday = null) {
        const controls = document.createElement('div');
        controls.className = 'home-event-calendar-controls';

        const prev = document.createElement('button');
        prev.type = 'button';
        prev.className = 'home-event-calendar-nav';
        prev.setAttribute('aria-label', '前の月を表示');
        prev.textContent = '‹';

        const title = createTextElement('span', calendar.monthLabel, 'home-event-calendar-controls__title');

        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'home-event-calendar-nav';
        next.setAttribute('aria-label', '次の月を表示');
        next.textContent = '›';

        prev.addEventListener('click', () => onMove(-1));
        next.addEventListener('click', () => onMove(1));
        controls.append(prev, title, next);
        if (onToday) {
            const today = createTextElement('button', '今日', 'home-event-calendar-nav home-event-calendar-today');
            today.type = 'button';
            today.setAttribute('aria-label', '今日の月に戻る');
            today.addEventListener('click', onToday);
            // 前月・翌月は左右端に置き、年月と今日を中央にまとめる。
            const center = document.createElement('div');
            center.className = 'home-event-calendar-controls__center';
            center.append(title, today);
            controls.replaceChildren(prev, center, next);
            controls.classList.add('home-event-calendar-controls--compact');
        }
        return controls;
    }

    function jumpToEventSummary_(targetIdsText) {
        const targetIds = String(targetIdsText || '').split(',').filter(Boolean);
        const targets = targetIds.map((id) => document.getElementById(id)).filter(Boolean);
        const target = targets[0];
        if (!target) return;

        target.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            block: 'center',
        });
        target.focus({ preventScroll: true });
        targets.forEach((item) => item.classList.remove('is-highlighted'));
        window.setTimeout(() => {
            targets.forEach((item) => item.classList.add('is-highlighted'));
        }, 20);
        window.setTimeout(() => {
            targets.forEach((item) => item.classList.remove('is-highlighted'));
        }, 900);
    }

    function handleCalendarJumpEvent_(event) {
        const day = event.target.closest('.home-event-calendar__day.has-event[data-event-summary-targets]');
        if (!day) return false;

        if (event.type === 'keydown') {
            if (event.key !== 'Enter' && event.key !== ' ') return false;
            event.preventDefault();
        }

        const calendarRoot = day.closest('[data-home-event-calendar]');
        if (calendarRoot && !calendarRoot.hasAttribute('data-home-event-calendar-full')) {
            renderDesktopSelectedDayEvents_(day.dataset.eventDateKey);
            return true;
        }

        if (day.closest('#homeEventCalendarModal')) {
            modalSelectedDayKey_ = day.dataset.eventDateKey || '';
            openEventCalendarModal_(currentEventItems_);
            return true;
        }

        if (summaryEventTab_ !== 'month') {
            summaryEventTab_ = 'month';
            renderEvents(currentEventItems_);
            window.requestAnimationFrame(() => jumpToEventSummary_(day.dataset.eventSummaryTargets));
            return true;
        }

        jumpToEventSummary_(day.dataset.eventSummaryTargets);
        return true;
    }

    function ensureEventCalendarModal_() {
        let modal = document.getElementById('homeEventCalendarModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'homeEventCalendarModal';
        modal.className = 'home-event-calendar-modal';
        modal.style.display = 'none';

        const content = document.createElement('div');
        content.className = 'home-event-calendar-modal__content';
        content.setAttribute('role', 'dialog');
        content.setAttribute('aria-modal', 'true');
        content.setAttribute('aria-labelledby', 'homeEventCalendarModalTitle');

        content.innerHTML = `
            <button type="button" class="home-event-calendar-modal__close" aria-label="閉じる">×</button>
            <div class="home-event-calendar-modal__head">
                <h3 id="homeEventCalendarModalTitle">イベントカレンダー</h3>
            </div>
            <div class="home-event-calendar-modal__body" data-home-event-calendar-modal-body></div>
        `;

        modal.append(content);
        modal.querySelector('.home-event-calendar-modal__close')?.addEventListener('click', closeEventCalendarModal_);
        modal.addEventListener('click', (event) => {
            if (event.target === modal) closeEventCalendarModal_();
        });
        modal.addEventListener('click', (event) => {
            handleCalendarJumpEvent_(event);
        });
        modal.addEventListener('keydown', (event) => {
            handleCalendarJumpEvent_(event);
        });

        document.body.append(modal);
        return modal;
    }

    function openEventCalendarModal_(items) {
        const modal = ensureEventCalendarModal_();
        const body = modal.querySelector('[data-home-event-calendar-modal-body]');
        const title = modal.querySelector('#homeEventCalendarModalTitle');
        const calendar = buildEventCalendarTable_(items);

        if (title) title.textContent = `イベントカレンダー（${calendar.monthLabel}）`;
        if (body) {
            body.replaceChildren(
                buildEventCalendarControls_(calendar, (amount) => {
                    visibleCalendarMonth_ = addMonths_(visibleCalendarMonth_ || calendar.monthBase, amount);
                    desktopSelectedDayKey_ = '';
                    modalSelectedDayKey_ = '';
                    openEventCalendarModal_(items);
                    renderEvents(currentEventItems_);
                }),
                calendar.table,
                buildModalEventPanel_(items, calendar)
            );
        }

        modal.style.display = 'flex';
        modal.querySelector('.home-event-calendar-modal__close')?.focus();
    }

    function closeEventCalendarModal_() {
        const modal = document.getElementById('homeEventCalendarModal');
        if (!modal) return;
        modal.style.display = 'none';
    }

    function renderEventCalendar_(items) {
        const root = document.querySelector('[data-home-event-calendar]');
        if (!root) return null;

        const isFullCalendar = root.hasAttribute('data-home-event-calendar-full');
        const calendar = buildEventCalendarTable_(items, {
            targetPrefix: isFullCalendar ? 'home-event-summary' : 'home-event-list',
            useMonthBands: !isFullCalendar && Boolean(document.querySelector('[data-home-month-calendar]')),
        });
        const controls = buildEventCalendarControls_(calendar, (amount) => {
            visibleCalendarMonth_ = addMonths_(visibleCalendarMonth_ || calendar.monthBase, amount);
            desktopSelectedDayKey_ = '';
            desktopSelectedItem_ = null;
            renderEvents(currentEventItems_);
        }, root.hasAttribute('data-home-month-calendar') ? returnHomeCalendarToToday_ : null);

        if (isFullCalendar) {
            root.replaceChildren(
                controls,
                calendar.table,
                buildEventCalendarSummary_(items, calendar)
            );

            if (!root.dataset.calendarJumpBound) {
                root.addEventListener('click', handleCalendarJumpEvent_);
                root.addEventListener('keydown', handleCalendarJumpEvent_);
                root.dataset.calendarJumpBound = 'true';
            }

            return calendar;
        }

        const inline = document.createElement('div');
        inline.className = 'home-event-calendar-inline';
        inline.append(
            controls,
            calendar.table
        );

        if (!root.dataset.calendarJumpBound) {
            root.addEventListener('click', handleCalendarJumpEvent_);
            root.addEventListener('keydown', handleCalendarJumpEvent_);
            root.dataset.calendarJumpBound = 'true';
        }

        root.replaceChildren(inline);
        return calendar;
    }

    function createMobileEventLabel_(item) {
        return createTextElement('span', getEventTypeLabel_(item), `home-label home-label--${normalizeEventType_(item?.type)}`);
    }

    function createEventCardRoot_(item, className) {
        const url = String(item?.url || '').trim();
        const element = document.createElement(url ? 'a' : 'article');
        element.className = className;

        if (url) {
            element.classList.add('home-event-link');
            element.href = url;
            element.setAttribute('aria-label', `${item?.title || 'イベント'}の詳細を開く`);
            if (/^https?:\/\//i.test(url)) {
                element.target = '_blank';
                element.rel = 'noopener noreferrer';
            }
        }

        return element;
    }

    const eventImageFallbacks_ = new Map();
    const EVENT_IMAGE_EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg'];

    // 未指定の画像だけ、同名ファイルを一度ずつ調べる。失敗時は画像なしの表示を維持。
    function findEventImageByTitle_(title) {
        if (!title || /[\\/]/.test(title)) return Promise.resolve('');
        if (!eventImageFallbacks_.has(title)) {
            const match = (async () => {
                const base = new URL('img/イベントカレンダー/', document.baseURI);
                for (const extension of EVENT_IMAGE_EXTENSIONS) {
                    const path = new URL(encodeURIComponent(title) + '.' + extension, base).href;
                    const image = new Image();
                    image.src = path;
                    try {
                        await image.decode();
                        return path;
                    } catch {
                        // この拡張子で表示できない場合は、次の候補を確認する。
                    }
                }
                return '';
            })();
            eventImageFallbacks_.set(title, match);
        }
        return eventImageFallbacks_.get(title);
    }

    // 背景画像だけを差し替え、カレンダーのタブや選択日には触らない。
    function applyEventBackground_(element, item, flag, property) {
        const apply = (url) => {
            element.classList.add(flag);
            element.style.setProperty(property, 'url(' + JSON.stringify(url) + ')');
            if (flag === 'has-card-image' && property === '--home-event-card-image') {
                // 画像自体の幅でグラデーションをかけ、カードの高さに応じて縮める。
                let art = element.querySelector('.home-event-card-art');
                if (!art) {
                    art = document.createElement('img');
                    art.className = 'home-event-card-art';
                    art.alt = '';
                    art.setAttribute('aria-hidden', 'true');
                    art.decoding = 'async';
                    element.prepend(art);
                }
                art.src = url;
            }
        };
        const explicitImage = String(item?.image || '').trim();
        if (explicitImage) {
            apply(new URL(encodeURI(explicitImage), document.baseURI).href);
            return;
        }
        findEventImageByTitle_(String(item?.title || '').trim()).then(url => {
            if (url && element.isConnected) apply(url);
        });
    }

    function appendEventLinkAction_(container, item) {
        if (!String(item?.url || '').trim()) return;
        container.append(createTextElement('span', '詳細を見る ↗', 'home-event-link__action'));
    }

    function createMobileOngoingEvent_(entry) {
        const item = entry.item || {};
        const type = normalizeEventType_(item.type);
        const row = createEventCardRoot_(item, `home-event-mobile-card home-event-mobile-card--${type}`);

        const meta = document.createElement('div');
        meta.className = 'home-event-mobile-card__meta';
        const endText = entry.endDate ? `${formatMonthDay_(entry.endDate)}まで` : '';
        meta.append(
            createTextElement('strong', item.title || 'イベント'),
            createTextElement('time', endText, 'home-event-mobile-card__date')
        );

        const body = document.createElement('div');
        body.className = 'home-event-mobile-card__body';
        body.append(
            meta,
            createMobileEventLabel_(item)
        );
        if (item.description) {
            body.append(createTextElement('p', item.description, 'home-event-mobile-description'));
        }
        appendEventLinkAction_(body, item);

        row.append(body);
        return row;
    }

    function createMobileUpcomingEvent_(entry) {
        const item = entry.item || {};
        const type = normalizeEventType_(item.type);
        const row = createEventCardRoot_(item, `home-event-mobile-row home-event-mobile-card--${type}`);

        const body = document.createElement('div');
        body.className = 'home-event-mobile-row__body';
        const meta = document.createElement('div');
        meta.className = 'home-event-mobile-row__meta';
        const date = createTextElement('time', formatUpcomingMobileDate_(entry), 'home-event-mobile-row__date');
        date.dateTime = item.startAt || item.date || '';
        meta.append(
            createTextElement('strong', item.title || 'イベント'),
            date
        );

        body.append(
            meta,
            createMobileEventLabel_(item)
        );
        if (item.description) {
            body.append(createTextElement('p', item.description, 'home-event-mobile-description'));
        }
        appendEventLinkAction_(body, item);

        row.append(body);
        return row;
    }

    function renderMobileEventTabContent_(list, items) {
        const today = getToday_();
        const entries = getEventEntries_(items);

        if (mobileEventTab_ === 'upcoming') {
            appendCompactEventList_(list, getUpcomingEvents_(getGeneralEventEntries_(entries), today, 7), {
                emptyText: '今後7日間に開始するイベントはありません。',
                getDateText: formatUpcomingMobileDate_,
                saleEntries: getSaleEventsForContext_(entries, 'upcoming', today, today),
            });
            return;
        }

        if (mobileEventTab_ === 'month') {
            appendCompactEventList_(list, getMonthEventsForDisplay_(getGeneralEventEntries_(entries), today), {
                limit: 5,
                showMoreButton: true,
                markEnded: true,
                emptyText: '今月のイベントはありません。',
                getDateText: formatMonthEventDateRange_,
                saleEntries: getSaleEventsForContext_(entries, 'month', today, today),
            });
            return;
        }

        if (mobileEventTab_ === 'tournament') {
            appendCompactEventList_(list, getMonthTournamentEvents_(entries, today), {
                emptyText: '今月の大会はまだありません。',
                markEnded: true,
                getDateText: formatMonthEventDateRange_,
            });
            return;
        }

        appendCompactEventList_(list, getOngoingEvents_(getGeneralEventEntries_(entries), today), {
            emptyText: '現在開催中のイベントはありません。',
            getDateText: (entry) => (entry.endDate ? `${formatMonthDay_(entry.endDate)}まで` : ''),
            saleEntries: getSaleEventsForContext_(entries, 'ongoing', today, today),
        });
    }

    function setMobileEventTab_(tabName) {
        mobileEventTab_ = tabName || 'ongoing';
        renderMobileEventOverview_(currentEventItems_);
    }

    function renderMobileEventOverview_(items) {
        const root = document.querySelector('[data-home-event-mobile-overview]');
        if (!root) return;

        const entries = getEventEntries_(items);
        const monthBase = getToday_();
        const tabs = document.createElement('div');
        tabs.className = 'home-event-desktop-tabs home-event-mobile-tabs';
        tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', 'イベント一覧の表示切り替え');

        [
            ['ongoing', '開催中'],
            ['upcoming', '今後7日間'],
            ['month', '今月'],
            ['tournament', '大会'],
        ].forEach(([key, labelText]) => {
            const button = createTextElement('button', labelText, 'home-event-desktop-tab');
            const isActive = mobileEventTab_ === key;
            button.type = 'button';
            button.setAttribute('role', 'tab');
            button.classList.toggle('is-active', isActive);
            button.setAttribute('aria-selected', String(isActive));
            addTournamentTabBadge_(button, key, entries, monthBase);
            button.addEventListener('click', () => setMobileEventTab_(key));
            tabs.append(button);
        });

        const list = document.createElement('div');
        list.className = 'home-event-desktop-list home-event-mobile-tab-list';
        renderMobileEventTabContent_(list, items);

        const button = createTextElement('button', 'カレンダーで見る', 'home-event-mobile-calendar-button');
        button.type = 'button';
        button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', () => openEventCalendarModal_(items));

        root.replaceChildren(tabs, list, button);
    }

    function setDesktopEventTab_(tabName) {
        desktopEventTab_ = tabName || 'ongoing';
        desktopSelectedDayKey_ = '';
        desktopSelectedItem_ = null;
        if (desktopEventTab_ === 'today') visibleCalendarMonth_ = addMonths_(getToday_(), 0);
        renderEvents(currentEventItems_);
    }

    function createCompactEventCard_(entry, options = {}) {
        const item = entry.item || {};
        const type = normalizeEventType_(item.type);
        const isTournament = isTournamentItem_(item);
        const card = createEventCardRoot_(item, `home-event-desktop-card home-event-mobile-card--${type}`);
        card.classList.toggle('is-ended', Boolean(options.isEnded));

        const body = document.createElement('div');
        body.className = 'home-event-desktop-card__body';

        const meta = document.createElement('div');
        meta.className = 'home-event-desktop-card__meta';
        meta.append(createTextElement('strong', item.title || 'イベント'));
        const schedule = document.querySelector('[data-home-month-calendar]') ? getHomeEventSchedule_(entry) : null;
        meta.classList.toggle('has-exact-schedule', Boolean(schedule));
        const dateText = options.exactDateText || schedule?.text || options.dateText || formatMonthEventDateRange_(entry);
        if (dateText) {
            const time = createTextElement('time', dateText, 'home-event-desktop-card__date');
            time.dateTime = item.startAt || item.date || '';
            meta.append(time);
        }

        const eventDetails = document.createElement('div');
        eventDetails.className = 'home-event-desktop-card__details';
        eventDetails.append(createMobileEventLabel_(item));
        if (options.isEnded) {
            eventDetails.append(createTextElement('span', '終了', 'home-event-ended-label'));
        }

        const tournamentTimeText = isTournament && !schedule?.start && !schedule?.end ? getTournamentTimeText_(item) : '';
        if (tournamentTimeText) {
            eventDetails.append(createTextElement('time', tournamentTimeText, 'home-event-desktop-card__time'));
        }

        // ホームではイベント名・期間・タグを一つの見出しにまとめる。
        if (schedule) {
            meta.append(eventDetails);
            body.append(meta);
        } else {
            body.append(meta, eventDetails);
        }

        if (item.description) {
            body.append(createTextElement('p', item.description, 'home-event-desktop-card__description'));
        }
        appendEventLinkAction_(body, item);

        applyEventBackground_(card, item, 'has-card-image', '--home-event-card-image');
        card.append(body);
        return card;
    }


    function appendSaleListToggle_(list, saleEntries, options = {}) {
        if (!Array.isArray(saleEntries) || !saleEntries.length) return;

        const button = createTextElement(
            'button',
            `販売ラインナップ（${saleEntries.length}件）`,
            'home-event-show-more home-event-sale-toggle'
        );
        const saleNodes = [];
        button.type = 'button';
        button.setAttribute('aria-expanded', 'false');
        button.addEventListener('click', () => {
            const isExpanded = button.getAttribute('aria-expanded') === 'true';
            if (isExpanded) {
                saleNodes.splice(0).forEach((node) => node.remove());
                button.textContent = `販売ラインナップ（${saleEntries.length}件）`;
                button.setAttribute('aria-expanded', 'false');
                return;
            }
            saleEntries.slice().sort(compareSaleLineupEntries_).forEach((entry) => {
                const today = getToday_();
                const card = createCompactEventCard_(entry, {
                    dateText: formatSaleEventDateText_(entry),
                    isEnded: Boolean(options.markEnded && isEndedEvent_(entry, today)),
                });
                saleNodes.push(card);
                list.append(card);
            });
            button.textContent = '販売ラインナップを閉じる';
            button.setAttribute('aria-expanded', 'true');
        });
        list.append(button);
    }

    function appendPermanentSaleEntries_(list, saleEntries, options = {}) {
        getPermanentSaleEntries_(Array.isArray(saleEntries) ? saleEntries : []).forEach((entry) => {
            const today = getToday_();
            list.append(createCompactEventCard_(entry, {
                dateText: formatSaleEventDateText_(entry),
                isEnded: Boolean(options.markEnded && isEndedEvent_(entry, today)),
            }));
        });
    }

    function appendCompactEventList_(list, entries, options = {}) {
        const limit = options.limit || entries.length;
        const saleEntries = Array.isArray(options.saleEntries) ? options.saleEntries : [];
        const limitedSaleEntries = getLimitedSaleEntries_(saleEntries);
        const visibleEntries = entries.slice(0, limit);
        if (!visibleEntries.length) {
            list.append(createTextElement('p', options.emptyText || '表示できるイベントはありません。', 'home-event-desktop-empty'));
            appendPermanentSaleEntries_(list, saleEntries, options);
            appendSaleListToggle_(list, limitedSaleEntries, options);
            return;
        }

        const appendEntries = (targetEntries) => {
            targetEntries.forEach((entry) => {
                const today = getToday_();
                const isEnded = Boolean(options.markEnded && isEndedEvent_(entry, today));
                list.append(createCompactEventCard_(entry, {
                    dateText: options.getDateText ? options.getDateText(entry) : '',
                    showDescription: options.showDescription,
                    isEnded,
                }));
            });
        };

        appendEntries(visibleEntries);

        if (entries.length > limit && options.showMoreButton) {
            const remainingEntries = entries.slice(limit);
            const button = createTextElement(
                'button',
                `さらに表示（残り${remainingEntries.length}件）`,
                'home-event-show-more'
            );
            button.type = 'button';
            button.addEventListener('click', () => {
                button.remove();
                appendEntries(remainingEntries);
            });
            list.append(button);
            appendPermanentSaleEntries_(list, saleEntries, options);
            appendSaleListToggle_(list, limitedSaleEntries, options);
            return;
        }

        /*
         * PC表示など件数制限だけを使う一覧では、残り件数のみ表示する
         */
        if (entries.length > limit) {
            list.append(createTextElement('p', `+${entries.length - limit}件`, 'home-event-desktop-more'));
        }

        appendPermanentSaleEntries_(list, saleEntries, options);
        appendSaleListToggle_(list, limitedSaleEntries, options);
    }

    function renderDesktopEventTabContent_(list, entries, calendar) {
        const today = getToday_();
        if (desktopEventTab_ === 'upcoming') {
            appendCompactEventList_(list, getUpcomingEvents_(getGeneralEventEntries_(entries), today, 7), {
                limit: 5,
                emptyText: '今後7日間に開始するイベントはありません。',
                getDateText: formatUpcomingMobileDate_,
                saleEntries: getSaleEventsForContext_(entries, 'upcoming', calendar?.monthBase || visibleCalendarMonth_ || today, today),
            });
            return;
        }

        if (desktopEventTab_ === 'month') {
            appendCompactEventList_(list, getMonthEventsForDisplay_(getGeneralEventEntries_(entries), calendar?.monthBase || visibleCalendarMonth_ || today, today), {
                markEnded: true,
                emptyText: 'この月のイベントはありません。',
                getDateText: formatMonthEventDateRange_,
                saleEntries: getSaleEventsForContext_(entries, 'month', calendar?.monthBase || visibleCalendarMonth_ || today, today),
            });
            return;
        }

        if (desktopEventTab_ === 'tournament') {
            appendCompactEventList_(list, getMonthTournamentEvents_(entries, calendar?.monthBase || visibleCalendarMonth_ || today), {
                limit: 8,
                emptyText: '今月の大会はまだありません。',
                markEnded: true,
                getDateText: formatMonthEventDateRange_,
            });
            return;
        }

        appendCompactEventList_(list, getOngoingEvents_(getGeneralEventEntries_(entries), today), {
            limit: 5,
            emptyText: '現在開催中のイベントはありません。',
            getDateText: (entry) => (entry.endDate ? `${formatMonthDay_(entry.endDate)}まで` : ''),
            saleEntries: getSaleEventsForContext_(entries, 'ongoing', calendar?.monthBase || visibleCalendarMonth_ || today, today),
        });
    }

    // 今日を含む月に戻す。販売・大会・カレンダーの月表示は共通とする。
    function returnHomeCalendarToToday_() {
        visibleCalendarMonth_ = addMonths_(getToday_(), 0);
        desktopSelectedDayKey_ = '';
        desktopSelectedItem_ = null;
        renderEvents(currentEventItems_);
    }

    // スマホでは日付選択を独立したモーダル内で表示する。
    function openHomeEventDayDialog_(dateKey, item = null) {
        let dialog = document.getElementById('homeEventDayDialog');
        if (!dialog) {
            dialog = document.createElement('dialog');
            dialog.id = 'homeEventDayDialog';
            dialog.className = 'home-event-day-dialog';
            dialog.setAttribute('aria-labelledby', 'homeEventDayDialogTitle');
            dialog.addEventListener('click', (event) => {
                if (event.target === dialog) {
                    const rect = dialog.getBoundingClientRect();
                    if (event.clientX < rect.left || event.clientX > rect.right
                        || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
                }
            });
            document.body.append(dialog);
        }

        const entries = getGeneralEventEntries_(getEventEntries_(currentEventItems_));
        const selected = item ? entries.find((entry) => entry.item === item) : null;
        const head = document.createElement('div');
        head.className = 'home-event-day-dialog__head';
        const title = createTextElement('h3', `${formatDate(dateKey)} のイベント`);
        title.id = 'homeEventDayDialogTitle';
        const close = createTextElement('button', '×', 'home-event-day-dialog__close');
        close.type = 'button';
        close.setAttribute('aria-label', '閉じる');
        close.addEventListener('click', () => dialog.close());
        head.append(title, close);

        const list = document.createElement('div');
        list.className = 'home-event-desktop-list home-event-day-dialog__list';
        if (selected) {
            const back = createTextElement('button', '← この日の一覧', 'home-event-desktop-back');
            back.type = 'button';
            back.addEventListener('click', () => openHomeEventDayDialog_(dateKey));
            list.append(back, createCompactEventCard_(selected));
        } else {
            appendCompactEventList_(list, getEventsOnDate_(entries, dateKey), {
                emptyText: 'この日のイベントはありません。',
            });
        }
        dialog.replaceChildren(head, list);
        if (!dialog.open) dialog.showModal();
        list.scrollTop = 0;
        close.focus({ preventScroll: true });
    }

    function renderDesktopSelectedDayEvents_(dateKey, item = null) {
        if (document.querySelector('[data-home-month-calendar]')
            && window.matchMedia('(max-width: 1024px)').matches) {
            openHomeEventDayDialog_(dateKey, item);
            return;
        }
        desktopSelectedDayKey_ = dateKey || '';
        desktopSelectedItem_ = item;
        renderDesktopEventPanel_(currentEventItems_, {
            monthBase: visibleCalendarMonth_ || getToday_(),
        });
    }

    // 今日開始・終了するものを優先し、継続中のイベントも同じ一覧に表示する。
    function renderHomeTodayCards_(list, entries) {
        const today = getToday_();
        const key = toDateKey_(today);
        const events = getEventsOnDate_(entries, key).sort((a, b) => {
            const priority = (entry) => toDateKey_(entry.startDate) === key
                || (entry.endDate && toDateKey_(entry.endDate) === key) ? 0 : 1;
            return priority(a) - priority(b) || compareEventEntriesByEnd_(a, b);
        });
        const dateText = `${formatMonthDay_(today)}（${['日', '月', '火', '水', '木', '金', '土'][today.getDay()]}）のイベント`;
        list.append(createTextElement('h3', dateText, 'home-event-today-heading'));
        if (!events.length) {
            list.append(createTextElement('p', '今日のイベントはありません。', 'home-event-desktop-empty'));
            return;
        }
        events.forEach((entry) => {
            const end = parseHomeSaleInstant_(entry.item.endAt, entry.item.endTime);
            list.append(createCompactEventCard_(entry, { isEnded: Number.isFinite(end) && end <= Date.now() }));
        });
    }

    function renderDesktopEventPanel_(items, calendar) {
        const root = document.querySelector('[data-home-event-desktop-panel]');
        if (!root) return;

        const homeFilter = Boolean(document.querySelector('[data-home-month-calendar]'));
        const narrow = homeFilter && window.matchMedia('(max-width: 1024px)').matches;
        const layout = root.closest('.home-event-layout');
        const entries = getEventEntries_(items).filter((entry) => !homeFilter || !isSaleEvent_(entry));
        const monthBase = calendar?.monthBase || visibleCalendarMonth_ || getToday_();
        if (homeFilter && desktopEventTab_ === 'ongoing') desktopEventTab_ = 'today';
        if (homeFilter && !narrow && desktopEventTab_ === 'calendar') desktopEventTab_ = 'today';
        if (homeFilter && layout) {
            layout.classList.add('home-event-layout--switchable');
            layout.dataset.eventView = desktopSelectedDayKey_ ? 'calendar' : desktopEventTab_;
            layout.querySelector(':scope > .home-event-desktop-tabs')?.remove();
            const mobileOverview = document.querySelector('[data-home-event-mobile-overview]');
            if (mobileOverview) mobileOverview.hidden = true;
        }

        const list = document.createElement('div');
        list.className = 'home-event-desktop-list';

        // 狭い画面ではタブをカレンダーより前に配置し、カレンダーは専用タブだけで表示する。
        const tabs = document.createElement('div');
        tabs.className = 'home-event-desktop-tabs';
        tabs.setAttribute('aria-label', 'イベント情報の表示切り替え');
        const monthLabels = getCalendarMonthTabLabels_(calendar?.monthBase);
        const tabDefinitions = homeFilter
            ? [['today', '今日'], ['sale', '販売'], ['tournament', '大会'], ...(narrow ? [['calendar', 'カレンダー']] : [])]
            : [['ongoing', '開催中'], ['upcoming', '今後7日'], ['month', monthLabels.month], ['tournament', monthLabels.tournament]];
        tabDefinitions.forEach(([key, labelText]) => {
            const button = createTextElement('button', labelText, 'home-event-desktop-tab');
            button.type = 'button';
            button.dataset.eventTab = key;
            const active = desktopSelectedDayKey_ && narrow ? key === 'calendar' : desktopEventTab_ === key;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
            addTournamentTabBadge_(button, key, entries, monthBase);
            if (homeFilter && key === 'sale') {
                // 販売中の件数だけを表示する。予定・終了・終了日未定は含めない。
                const count = groupHomeSales_(items, monthBase).ongoing.length;
                if (count) {
                    button.classList.add('has-events');
                    button.append(createTextElement('span', String(count), 'home-event-tab-badge home-event-tab-badge--sale'));
                    button.setAttribute('aria-label', `販売、販売中${count}件`);
                }
            }
            button.addEventListener('click', () => setDesktopEventTab_(key));
            tabs.append(button);
        });
        if (narrow && layout) layout.prepend(tabs);

        if (desktopSelectedDayKey_) {
            const head = document.createElement('div');
            head.className = 'home-event-desktop-selected-head';
            const selected = entries.find((entry) => entry.item === desktopSelectedItem_);

            const back = createTextElement('button', selected ? '← この日の一覧' : '← 一覧へ戻る', 'home-event-desktop-back');
            back.type = 'button';
            back.addEventListener('click', () => {
                if (!selected) desktopSelectedDayKey_ = '';
                desktopSelectedItem_ = null;
                if (!selected) document.querySelector('.home-month-bands__day.is-selected')?.classList.remove('is-selected');
                renderDesktopEventPanel_(currentEventItems_, calendar);
            });

            head.append(
                back,
                createTextElement('h3', `${formatDate(desktopSelectedDayKey_)} のイベント`, 'home-event-desktop-title')
            );

            if (selected) {
                list.append(createCompactEventCard_(selected));
            } else {
                appendCompactEventList_(list, getGeneralEventEntries_(getEventsOnDate_(entries, desktopSelectedDayKey_)), {
                    emptyText: 'この日のイベントはありません。',
                    saleEntries: getSaleEventsOnDate_(entries, desktopSelectedDayKey_),
                });
            }

            root.replaceChildren(head, list);
            syncDesktopEventPanelHeight_();
            return;
        }

        if (homeFilter && narrow && ['sale', 'tournament'].includes(desktopEventTab_)) {
            const controls = buildEventCalendarControls_({
                monthLabel: `${monthBase.getFullYear()}年${monthBase.getMonth() + 1}月`,
            }, (amount) => {
                visibleCalendarMonth_ = addMonths_(monthBase, amount);
                renderEvents(currentEventItems_);
            }, returnHomeCalendarToToday_);
            controls.classList.add('home-event-list-month-controls');
            list.append(controls);
        }
        if (homeFilter && desktopEventTab_ === 'today') renderHomeTodayCards_(list, entries);
        else if (homeFilter && desktopEventTab_ === 'sale') renderHomeSaleCards_(list, items, monthBase);
        else if (homeFilter && desktopEventTab_ === 'calendar') {
            list.append(createTextElement('p', '日付やイベントを選ぶと詳細を表示できます。', 'home-event-desktop-empty'));
        } else renderDesktopEventTabContent_(list, entries, calendar);
        root.replaceChildren(...(narrow ? [list] : [tabs, list]));
        syncDesktopEventPanelHeight_();
    }

    function syncDesktopEventPanelHeight_() {
        const calendar = document.querySelector('[data-home-event-calendar]');
        const column = document.querySelector('.home-event-list-column');
        if (!calendar || !column) return;

        if (window.matchMedia('(max-width: 1024px)').matches) {
            column.style.removeProperty('--home-event-calendar-height');
            return;
        }

        // 少数のイベントは全体を見せ、件数が多い場合だけ一覧内をスクロールする。
        const cards = [...column.querySelectorAll('.home-event-desktop-card')]
            .filter((card) => !card.closest('details:not([open])'));
        column.classList.toggle('is-short-event-list', calendar.hasAttribute('data-home-month-calendar') && cards.length <= 2);
        const height = Math.round(calendar.getBoundingClientRect().height);
        if (height > 0) {
            column.style.setProperty('--home-event-calendar-height', `${height}px`);
        }
    }

    function bindDesktopEventPanelHeight_() {
        const calendar = document.querySelector('[data-home-event-calendar]');
        if (!calendar || calendar.dataset.desktopHeightBound === '1') return;
        calendar.dataset.desktopHeightBound = '1';

        if ('ResizeObserver' in window) {
            const observer = new ResizeObserver(syncDesktopEventPanelHeight_);
            observer.observe(calendar);
        }
        window.addEventListener('resize', syncDesktopEventPanelHeight_);
        if (calendar.hasAttribute('data-home-month-calendar')) {
            window.matchMedia('(max-width: 1024px)').addEventListener('change', (event) => {
                const dialog = document.getElementById('homeEventDayDialog');
                if (!event.matches && dialog?.open) dialog.close();
                if (event.matches) {
                    desktopSelectedDayKey_ = '';
                    desktopSelectedItem_ = null;
                }
                renderEvents(currentEventItems_);
            });
        }
    }

    function setModalEventTab_(tabName) {
        modalEventTab_ = tabName || 'ongoing';
        modalSelectedDayKey_ = '';
        openEventCalendarModal_(currentEventItems_);
    }

    function renderModalEventTabContent_(list, entries, calendar) {
        const today = getToday_();
        if (modalEventTab_ === 'upcoming') {
            appendCompactEventList_(list, getUpcomingEvents_(getGeneralEventEntries_(entries), today, 7), {
                limit: 5,
                emptyText: '今後7日間に開始するイベントはありません。',
                getDateText: formatUpcomingMobileDate_,
                saleEntries: getSaleEventsForContext_(entries, 'upcoming', calendar?.monthBase || visibleCalendarMonth_ || today, today),
            });
            return;
        }

        if (modalEventTab_ === 'month') {
            appendCompactEventList_(list, getMonthEventsForDisplay_(getGeneralEventEntries_(entries), calendar?.monthBase || visibleCalendarMonth_ || today, today), {
                limit: 8,
                markEnded: true,
                emptyText: 'この月のイベントはありません。',
                getDateText: formatMonthEventDateRange_,
                saleEntries: getSaleEventsForContext_(entries, 'month', calendar?.monthBase || visibleCalendarMonth_ || today, today),
            });
            return;
        }

        if (modalEventTab_ === 'tournament') {
            appendCompactEventList_(list, getMonthTournamentEvents_(entries, calendar?.monthBase || visibleCalendarMonth_ || today), {
                limit: 8,
                emptyText: '今月の大会はまだありません。',
                markEnded: true,
                getDateText: formatMonthEventDateRange_,
            });
            return;
        }

        appendCompactEventList_(list, getOngoingEvents_(getGeneralEventEntries_(entries), today), {
            limit: 5,
            emptyText: '現在開催中のイベントはありません。',
            getDateText: (entry) => (entry.endDate ? `${formatMonthDay_(entry.endDate)}まで` : ''),
            saleEntries: getSaleEventsForContext_(entries, 'ongoing', calendar?.monthBase || visibleCalendarMonth_ || today, today),
        });
    }

    function buildModalEventPanel_(items, calendar) {
        const panel = document.createElement('section');
        panel.className = 'home-event-modal-panel';

        const entries = getEventEntries_(items);
        const list = document.createElement('div');
        list.className = 'home-event-desktop-list home-event-modal-list';

        if (modalSelectedDayKey_) {
            const head = document.createElement('div');
            head.className = 'home-event-desktop-selected-head';

            const back = createTextElement('button', '← 一覧へ戻る', 'home-event-desktop-back');
            back.type = 'button';
            back.addEventListener('click', () => {
                modalSelectedDayKey_ = '';
                openEventCalendarModal_(currentEventItems_);
            });

            head.append(
                back,
                createTextElement('h3', `${formatDate(modalSelectedDayKey_)} のイベント`, 'home-event-desktop-title')
            );

            appendCompactEventList_(list, getGeneralEventEntries_(getEventsOnDate_(entries, modalSelectedDayKey_)), {
                emptyText: 'この日のイベントはありません。',
                saleEntries: getSaleEventsOnDate_(entries, modalSelectedDayKey_),
            });

            panel.append(head, list);
            return panel;
        }

        const tabs = document.createElement('div');
        tabs.className = 'home-event-desktop-tabs home-event-modal-tabs';
        const monthLabels = getCalendarMonthTabLabels_(calendar?.monthBase);
        [
            ['ongoing', '開催中'],
            ['upcoming', '今後7日'],
            ['month', monthLabels.month],
            ['tournament', monthLabels.tournament],
        ].forEach(([key, labelText]) => {
            const button = createTextElement('button', labelText, 'home-event-desktop-tab');
            button.type = 'button';
            button.classList.toggle('is-active', modalEventTab_ === key);
            button.setAttribute('aria-pressed', String(modalEventTab_ === key));
            addTournamentTabBadge_(button, key, entries, calendar?.monthBase || getToday_());
            button.addEventListener('click', () => setModalEventTab_(key));
            tabs.append(button);
        });

        renderModalEventTabContent_(list, entries, calendar);
        panel.append(tabs, list);
        return panel;
    }


    // =========================
    // ホームのカレンダー切り替え
    // =========================

    // 時刻にかかわらず、カレンダー上の同じ日付をひとつの位置として扱う。
    function addCalendarDays_(date, days) {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
    }

    // =========================
    // 販売一覧
    // =========================

    // シートにタイムゾーンがない時刻は、日本時間として販売中か判定する。
    function parseHomeSaleInstant_(value, clock = '') {
        const text = String(value || '').trim();
        if (!text) return NaN;
        if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
            const time = /^\d{1,2}:\d{2}$/.test(clock) ? clock.padStart(5, '0') : '00:00';
            return Date.parse(text + 'T' + time + '+09:00');
        }
        const timestamp = text.replace(' ', 'T');
        return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp) ? timestamp : timestamp + '+09:00');
    }

    function groupHomeSales_(items, monthBase, now = Date.now()) {
        const monthStart = parseHomeSaleInstant_(toDateKey_(addMonths_(monthBase, 0)));
        const nextMonth = parseHomeSaleInstant_(toDateKey_(addMonths_(monthBase, 1)));
        const groups = { ongoing: [], upcoming: [], starts: [], ended: [] };
        getEventEntries_(items).filter(isSaleEvent_).forEach((entry) => {
            const item = entry.item;
            const startValue = item.startAt || item.date;
            const start = parseHomeSaleInstant_(startValue, item.startTime);
            const end = parseHomeSaleInstant_(item.endAt, item.endTime);
            const sale = { entry, start, end };
            // 終了日時があるものは販売期間、ないものは開始日で表示月を判定する。
            if (!Number.isFinite(start) || start >= nextMonth) return;
            if (start < monthStart && !(end > monthStart)) return;
            if (start > now) groups.upcoming.push(sale);
            else if (Number.isFinite(end) && end <= now) groups.ended.push(sale);
            else if (Number.isFinite(end)) groups.ongoing.push(sale);
            else groups.starts.push(sale);
        });
        groups.ongoing.sort((a, b) => a.end - b.end || a.start - b.start);
        groups.upcoming.sort((a, b) => a.start - b.start);
        groups.starts.sort((a, b) => b.start - a.start);
        groups.ended.sort((a, b) => b.end - a.end);
        return groups;
    }

    // 販売のタブには写真・商品名・期間がそろったカードを並べる。
    function renderHomeSaleCards_(list, items, monthBase) {
        const groups = groupHomeSales_(items, monthBase);
        if (!Object.values(groups).some((sales) => sales.length)) {
            list.append(createTextElement('p', 'この月の販売情報はありません。', 'home-event-desktop-empty'));
            return;
        }
        function append_(title, sales, collapse = false) {
            const group = document.createElement(collapse ? 'details' : 'section');
            group.className = 'home-sale-card-group';
            group.append(createTextElement(collapse ? 'summary' : 'h3', title + (sales.length ? '（' + sales.length + '件）' : '')));
            const makeCards = () => sales.forEach(({ entry }) => {
                const text = getHomeEventSchedule_(entry).text;
                group.append(createCompactEventCard_(entry, { exactDateText: text, isEnded: sales === groups.ended }));
            });
            if (collapse) group.addEventListener('toggle', () => {
                if (group.open && group.childElementCount === 1) makeCards();
                syncDesktopEventPanelHeight_();
            });
            else makeCards();
            list.append(group);
        }
        if (groups.ongoing.length) append_('販売中', groups.ongoing);
        if (groups.upcoming.length) append_('販売予定', groups.upcoming);
        if (groups.starts.length) append_('販売開始', groups.starts);
        if (groups.ended.length) append_('終了した販売', groups.ended, true);
    }

    function renderEvents(items) {
        currentEventItems_ = Array.isArray(items) ? items : [];
        // 専用画面を開くまで月間表の描画を遅らせる。
        const appView = document.querySelector('[data-app-home-active-view]');
        if (appView && appView.dataset.appHomeActiveView !== 'calendar') return;
        renderMobileEventOverview_(currentEventItems_);
        const calendar = renderEventCalendar_(items);
        renderDesktopEventPanel_(currentEventItems_, calendar);
    }

    function normalizeEventType_(type) {
        const key = String(type || '').trim();

        const map = {
            official: 'official',
            pack: 'pack',
            prediction: 'prediction',
            user: 'user',
            site: 'site',
            tournament: 'tournament',
            login: 'login',
            sale: 'sale',
            craft: 'craft',
            other: 'other',
            '期間限定パック': 'pack',
            '公式大会': 'tournament',
            'ユーザー大会': 'user',
            'ゲームイベント': 'official',
            '販売': 'pack',
            '宝箱': 'prediction',
            'ログイン': 'login',
            '分解生成': 'craft',
            '生成分解': 'craft',
            'その他': 'other',
        };

        return map[key] || 'site';
    }

    function createEmptyItem_(message) {
        const article = document.createElement('article');
        article.className = 'home-list-item';

        const body = document.createElement('div');
        body.append(createTextElement('p', message));

        article.append(body);
        return article;
    }

    function createEmptyFeatureItem_(message) {
        const article = document.createElement('article');
        article.className = 'home-feature-card home-feature-card--empty';
        article.append(createTextElement('p', message));
        return article;
    }

    async function fetchHomeData() {
        const response = await fetch(HOME_DATA_URL, {
            method: 'GET',
            cache: 'no-store',
        });

        if (!response.ok) {
            throw new Error(`home-data.json fetch failed: ${response.status}`);
        }

        const json = await response.json();

        if (!json || json.ok === false) {
            throw new Error(json?.error || 'home-data.json response error');
        }

        return {
            news: Array.isArray(json.news) ? json.news : [],
            events: Array.isArray(json.events) ? json.events : [],
            features: Array.isArray(json.features) ? json.features : [],
        };
    }

    function bindDisabledLinks() {
        document.addEventListener('click', (event) => {
            const link = event.target.closest('[data-home-disabled-link]');
            if (!link) return;
            event.preventDefault();
        });
    }

    function bindEventCalendarModalKeys_() {
        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            const calendarModal = document.getElementById('homeEventCalendarModal');
            if (calendarModal && calendarModal.style.display !== 'none') closeEventCalendarModal_();
        });
    }

    // アプリホームでは全カレンダーではなく今日の予定を抜粋する。
    function renderAppDashboard_(data, failed = false) {
        const eventRoot = document.querySelector('[data-app-dashboard-events]');
        if (!eventRoot) return;
        // 日付を変更するのはローカルのアプリホーム試作だけ。
        let today = getToday_();
        const local = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(location.hostname);
        const params = new URLSearchParams(location.search);
        const testDate = local && /^\d{4}-\d{2}-\d{2}$/.test(params.get('preview-date') || '') ? parseDate_(params.get('preview-date')) : null;
        if (testDate) today = testDate;
        const key = toDateKey_(today);
        const date = document.querySelector('[data-app-dashboard-date]');
        if (date) date.textContent = formatMonthDay_(today) + (testDate ? '（確認用）' : '');
        // 実配信は行わず、ローカルだけで仮広告を表示する。
        const ad = document.querySelector('.app-ad-mock--launcher');
        if (ad) ad.hidden = !(local && params.get('ad-preview') !== '0');
        const events = getEventsOnDate_(getEventEntries_(data.events), key);
        const priority = entry => toDateKey_(entry.startDate) === key || (entry.endDate && toDateKey_(entry.endDate) === key) ? 0 : 1;
        events.sort((a, b) => priority(a) - priority(b) || compareEventEntriesByEnd_(a, b));
        eventRoot.replaceChildren();
        if (!events.length) eventRoot.append(createTextElement('p', failed ? 'イベント情報を読み込めませんでした。' : '今日のイベントはありません。', 'app-dashboard-note'));
        const limit = matchMedia('(max-width: 767px) and (max-height: 720px)').matches ? 2 : 3;
        for (const entry of events.slice(0, limit)) {
            const row = document.createElement('div');
            row.className = 'app-dashboard-event-row';
            const start = toDateKey_(entry.startDate) === key;
            const end = entry.endDate && toDateKey_(entry.endDate) === key;
            const schedule = getHomeEventSchedule_(entry);
            const timing = end ? [schedule.end, '終了'].filter(Boolean).join(' ') : start ? [schedule.start, '開始'].filter(Boolean).join(' ') : entry.endDate ? formatMonthDay_(entry.endDate) + 'まで' : getEventTypeLabel_(entry.item);
            const label = createTextElement('small', timing);
            label.classList.toggle('is-today', Boolean(start || end));
            row.append(createTextElement('strong', entry.item.title || 'イベント'), label);
            eventRoot.append(row);
        }
        if (events.length > limit) eventRoot.append(createTextElement('p', 'ほか' + (events.length - limit) + '件', 'app-dashboard-note'));

    }

    async function init() {
        bindDisabledLinks();
        bindEventCalendarModalKeys_();
        bindDesktopEventPanelHeight_();
        if (document.querySelector('[data-app-home-view="calendar"]')) {
            const openAppCalendar = (view) => {
                if (view !== 'calendar') return;
                desktopEventTab_ = matchMedia('(max-width: 1024px)').matches ? 'calendar' : 'today';
                desktopSelectedDayKey_ = '';
                desktopSelectedItem_ = null;
                renderEvents(currentEventItems_);
            };
            window.addEventListener('app-home:view-change', event => openAppCalendar(event.detail));
            if (location.hash === '#calendar') openAppCalendar('calendar');
        }

        const initialData = getInitialHomeData_();
        renderNews(initialData.news);
        renderEvents(initialData.events);
        setupHomeAdPreview_();
        renderFeatures(initialData.features);

        try {
            const data = await fetchHomeData();
            renderAppDashboard_(data);
            const compact = matchMedia('(max-width: 767px) and (max-height: 720px)');
            if (document.querySelector('[data-app-dashboard-events]')) compact.addEventListener?.('change', () => renderAppDashboard_(data));
            renderNews(data.news);
            renderEvents(data.events);
            renderFeatures(data.features);
        } catch (error) {
            console.warn(error);
            renderAppDashboard_(initialData, true);
            renderNews(initialData.news);
            renderEvents(initialData.events);
            renderFeatures(initialData.features);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
