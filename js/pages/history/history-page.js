(() => {
    'use strict';

    const timeline = document.querySelector('#history-timeline');
    const index = document.querySelector('#history-index');
    const indexToggle = index.querySelector('.history-index-toggle');
    const indexLinks = index.querySelector('#history-index-links');
    const dialog = document.querySelector('#history-card-dialog');
    const cardDetail = document.querySelector('#history-card-detail');
    const exportActions = document.querySelector('#history-export-actions');
    const exportButton = document.querySelector('#history-export-button');
    const exportStatus = document.querySelector('#history-export-status');
    const snapshots = new Map();
    let adjustmentsPromise;
    const RACE_ORDER = ['ドラゴン', 'アンドロイド', 'エレメンタル', 'ルミナス', 'シェイド', 'イノセント', '旧神'];
    let lastTrigger;

    function el(tag, className, label) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (label != null) node.textContent = label;
        return node;
    }

    async function json(file) {
        const response = await fetch(new URL('public/' + file, document.baseURI));
        if (!response.ok) throw new Error(file);
        return response.json();
    }

    function japanToday() {
        return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
    }

    function putImage(card, className, decorative = false, snapshotDate) {
        const img = el('img');
        img.alt = decorative ? '' : card.name;
        img.loading = className ? 'eager' : 'lazy';
        img.decoding = 'async';
        const figure = className ? el('div', className) : null;
        if (figure) figure.append(img);
        // 比較には各時点のカード情報を渡し、共通の旧画像・未更新判定を使う。
        window.setCardImageSrc(img, card, { snapshotDate });
        return figure || img;
    }

    function effects(card) {
        const rows = [];
        if (card.effectNotice) return [{ title: '', text: card.effectNotice }];
        for (let i = 1; i <= 2; i++) {
            const title = String(card['effect_name' + i] || '').trim();
            const text = String(card['effect_text' + i] || '').trim();
            if (title || text) rows.push({ title, text });
        }
        if (!rows.length && card.effect_text_all?.trim()) rows.push({ title: '', text: card.effect_text_all.trim() });
        return rows;
    }

    // 共通の先頭・末尾はそのまま残し、効果全文のうち違いのある範囲を強調する。
    function appendDifference(node, value, other) {
        if (other === undefined || value === other) {
            node.textContent = value;
            return;
        }
        const a = Array.from(value);
        const b = Array.from(other);
        let start = 0;
        let end = 0;
        while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
        while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
        const changed = a.slice(start, a.length - end).join('');
        node.append(a.slice(0, start).join(''));
        if (changed) node.append(el('mark', 'history-changed', changed));
        if (end) node.append(a.slice(-end).join(''));
    }

    function effectBox(effect, other) {
        const box = el('section', 'history-effect');
        if (!effect) {
            box.append(el('p', '', '効果なし'));
            return box;
        }
        if (effect.title) {
            const h = el('h4');
            appendDifference(h, effect.title, other?.title);
            box.append(h);
        }
        const p = el('p');
        appendDifference(p, effect.text, other?.text);
        box.append(p);
        return box;
    }

    function stat(label, value, changed) {
        const row = el('p', 'history-stat');
        row.append(label + ' ', el(changed ? 'mark' : 'span', changed ? 'history-changed' : '', value ?? '—'));
        return row;
    }

    function showCard(entry, item, trigger) {
        lastTrigger = trigger;
        const { before, card } = item;
        exportActions.hidden = !before;
        setExportBusy(false);
        exportStatus.classList.remove('is-error');
        exportStatus.textContent = '';
        dialog.dataset.race = card.race || '';
        document.querySelector('#history-card-context').textContent = before ? 'カード調整 · ' + entry.date : '新カード · ' + entry.date;
        document.querySelector('#history-card-name').textContent = card.name;
        cardDetail.className = before ? 'history-compare' : 'history-single';
        cardDetail.replaceChildren();
        if (before) {
            cardDetail.append(
                el('h3', 'history-side-title', '調整前'),
                el('h3', 'history-side-title history-side-title--after', '調整後')
            );
            // 画像未登録のトークンでも数値・効果の比較はできるようにする。
            if (!item.token) {
                cardDetail.append(
                    putImage(before, 'history-figure carddetail-thumb', false, entry.before),
                    putImage(card, 'history-figure carddetail-thumb', false, entry.snapshot)
                );
            }
            for (const [key, label] of [['cost', 'コスト'], ['power', 'パワー']]) {
                const changed = before[key] !== card[key];
                cardDetail.append(stat(label, before[key], changed), stat(label, card[key], changed));
            }
            const oldEffects = effects(before);
            const newEffects = effects(card);
            const count = Math.max(oldEffects.length, newEffects.length, 1);
            for (let i = 0; i < count; i++) {
                cardDetail.append(
                    effectBox(oldEffects[i], newEffects[i] || { title: '', text: '' }),
                    effectBox(newEffects[i], oldEffects[i] || { title: '', text: '' })
                );
            }
        } else {
            cardDetail.append(putImage(card, 'history-figure carddetail-thumb', false, entry.snapshot));
            const rows = effects(card);
            const effectList = el('div', 'history-single-effects');
            for (const effect of rows.length ? rows : [null]) effectList.append(effectBox(effect));
            cardDetail.append(effectList);
        }
        dialog.showModal();
        dialog.scrollTop = 0;
    }


    function setExportBusy(isBusy) {
        const label = isBusy ? '比較画像を生成中' : '比較を画像化';
        exportButton.disabled = isBusy;
        exportButton.setAttribute('aria-busy', String(isBusy));
        exportButton.setAttribute('aria-label', label);
        exportButton.title = label;
    }

    // 比較内容だけを別枠に複製し、画面幅に関係なく同じ横並びで画像化する。
    async function exportComparison() {
        if (exportButton.disabled || exportActions.hidden || !dialog.open) return;
        const firstRow = cardDetail.firstElementChild;
        const isCurrent = () => dialog.open && cardDetail.firstElementChild === firstRow;
        setExportBusy(true);
        exportStatus.classList.remove('is-error');
        exportStatus.textContent = '';
        let frame;
        let imageTimer;
        try {
            if (typeof window.html2canvas !== 'function' || typeof window.showDeckImgPreviewModal !== 'function') {
                throw new Error('画像生成を読み込めませんでした。再読み込みしてお試しください。');
            }
            const images = [...cardDetail.querySelectorAll('.history-figure > img')];
            // 旧画像への切替と「画像未更新」バッジの表示が終わってから複製する。
            await Promise.race([
                document.fonts.ready.then(() => Promise.all(images.map(img => img.decode()))),
                new Promise((_, reject) => {
                    imageTimer = setTimeout(() => reject(new Error('カード画像の読み込みが終わりませんでした。')), 10000);
                }),
            ]);
            await new Promise(resolve => requestAnimationFrame(resolve));
            if (!isCurrent()) return;

            frame = el('div', 'history-dialog history-export-frame');
            frame.id = 'history-export-frame';
            frame.setAttribute('aria-hidden', 'true');
            // 既存の種族色を、画像ライブラリが読める形式の RGB に変える。
            const pixel = document.createElement('canvas').getContext('2d');
            pixel.fillStyle = getComputedStyle(dialog).backgroundColor;
            pixel.fillRect(0, 0, 1, 1);
            const rgb = pixel.getImageData(0, 0, 1, 1).data;
            Object.assign(frame.style, {
                position: 'fixed', left: '-10000px', top: '0', width: '650px',
                maxWidth: 'none', maxHeight: 'none', padding: '10px 20px 8px',
                backgroundColor: 'rgb(' + Array.from(rgb.slice(0, 3)).join(', ') + ')',
            });
            const title = document.querySelector('#history-card-name').textContent;
            const dateLine = document.querySelector('#history-card-context').textContent;
            const date = dateLine.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '';
            const head = el('div', 'history-export-head');
            head.append(el('h2', '', title));
            if (date) {
                const time = el('time', '', date.replaceAll('-', '.'));
                time.dateTime = date;
                head.append(time);
            }
            const contents = cardDetail.cloneNode(true);
            contents.removeAttribute('id');
            // キャプチャ時に強調の背景が隣の句読点を覆わないよう、通常文字を前面に置く。
            contents.querySelectorAll('.history-effect p, .history-effect h4').forEach(line => {
                if (!line.querySelector('mark')) return;
                [...line.childNodes].forEach(node => {
                    if (node.nodeType !== Node.TEXT_NODE || !node.textContent) return;
                    const text = el('span', '', node.textContent);
                    text.style.position = 'relative';
                    text.style.zIndex = '1';
                    node.replaceWith(text);
                });
            });
            frame.append(head, contents, el('p', 'history-export-credit',
                'https://mosurogia.github.io/mesorogia-cards/history.html'));
            document.body.append(frame);
            const canvas = await window.html2canvas(frame, {
                backgroundColor: '#fff', scale: 2, useCORS: true, windowWidth: 1024,
                imageTimeout: 10000, logging: false,
                onclone: (doc) => {
                    const target = doc.querySelector('#history-export-frame');
                    target.style.position = 'absolute';
                    target.style.left = '0';
                    target.style.top = '0';
                },
            });
            if (!isCurrent()) return;
            const fileName = ['メソロギア_カード調整', date, title].filter(Boolean).join('_')
                .replace(/[\\/:*?"<>|]/g, '-') + '.png';
            const blob = await new Promise((resolve, reject) => {
                canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNGに変換できませんでした。')), 'image/png');
            });
            if (!isCurrent()) return;
            // ネイティブダイアログの上に通常のプレビューは重ねられないため、閉じてから表示する。
            dialog.close();
            window.showDeckImgPreviewModal([{ blob, fileName }]);
        } catch (error) {
            if (isCurrent()) {
                exportStatus.classList.add('is-error');
                exportStatus.textContent = '画像化できませんでした。時間をおいてもう一度お試しください。';
                console.warn('比較画像の生成に失敗しました', error);
            }
        } finally {
            clearTimeout(imageTimer);
            frame?.remove();
            if (isCurrent()) setExportBusy(false);
        }
    }

    exportButton.addEventListener('click', exportComparison);
    dialog.querySelector('.history-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        setExportBusy(false);
        cardDetail.replaceChildren();
        lastTrigger?.focus({ preventScroll: true });
    });

    function cardList(entry) {
        const details = el('details', 'history-details');
        const list = el('div', 'history-list');
        const summary = el('summary', '', entry.type === 'pack' ? '収録カードを見る' : '調整カードを見る');
        details.append(summary, list);
        const close = el('button', 'history-list-close', entry.type === 'pack' ? '収録カードを閉じる' : '調整カードを閉じる');
        close.type = 'button';
        close.addEventListener('click', () => {
            details.open = false;
            // 一覧が消えた後も、どの年表項目を見ていたか分かる位置に戻す。
            summary.focus({ preventScroll: true });
            details.closest('.history-entry')?.scrollIntoView({ behavior: 'instant', block: 'start' });
        });
        details.append(close);
        let loaded = false;
        details.addEventListener('toggle', async () => {
            if (!details.open || loaded) return;
            loaded = true;
            const waiting = el('p', 'history-note', 'カードを読み込み中…');
            waiting.setAttribute('role', 'status');
            list.replaceChildren(waiting);
            try {
                const items = await loadCardsForEntry(entry);
                list.replaceChildren();
                buildList(list, { ...entry, items });
            } catch (error) {
                loaded = false;
                list.replaceChildren(el('p', 'history-note', 'カードを読めませんでした。いったん閉じて開き直してください。'));
                console.error('年表のカードを読み込めませんでした', error);
            }
        });
        return details;
    }

    // マウスで横に動かしたときだけドラッグとし、通常クリック・タッチ操作はそのまま通す。
    function bindCardRowDrag(track) {
        let gesture = null;
        let suppressClick = false;

        track.addEventListener('pointerdown', (event) => {
            suppressClick = false;
            if (event.pointerType !== 'mouse' || event.button !== 0 || !track.classList.contains('is-scrollable')) return;
            const bounds = track.getBoundingClientRect();
            if (event.clientY >= bounds.top + track.clientHeight) return;
            gesture = { id: event.pointerId, x: event.clientX, scroll: track.scrollLeft };
        });

        track.addEventListener('pointermove', (event) => {
            if (gesture?.id !== event.pointerId) return;
            const delta = event.clientX - gesture.x;
            if (!suppressClick) {
                if (Math.abs(delta) < 6) return;
                suppressClick = true;
                track.setPointerCapture(event.pointerId);
                track.classList.add('is-dragging');
            }
            event.preventDefault();
            track.scrollLeft = gesture.scroll - delta;
        });

        const finish = (event) => {
            if (gesture?.id !== event.pointerId) return;
            gesture = null;
            track.classList.remove('is-dragging');
        };
        track.addEventListener('pointerup', finish);
        track.addEventListener('pointercancel', finish);
        track.addEventListener('lostpointercapture', finish);
        track.addEventListener('pointerleave', (event) => {
            if (!suppressClick) finish(event);
        });
        track.addEventListener('dragstart', (event) => event.preventDefault());
        track.addEventListener('click', (event) => {
            if (!suppressClick || event.detail === 0) return;
            suppressClick = false;
            event.preventDefault();
            event.stopPropagation();
        }, true);
    }

    // 一覧はカード名を印字せず、読み上げ用の名前だけを残す。
    function makeCardRow(entry, items, race) {
        const section = el('section', 'history-race');
        const head = el('div', 'history-race-head');
        const track = el('div', 'history-card-track');
        const label = race || (entry.type === 'pack' ? '収録カード' : '調整カード');
        track.setAttribute('role', 'group');
        track.setAttribute('aria-label', label);
        if (race) {
            section.dataset.race = race;
            head.append(el('h3', 'history-race-title', race));
        }

        const controls = el('div', 'history-scroll-controls');
        controls.hidden = true;
        const makeArrow = (glyph, direction) => {
            const button = el('button', 'history-scroll-arrow', glyph);
            button.type = 'button';
            button.setAttribute('aria-label', label + 'を' + (direction < 0 ? '左' : '右') + 'へスクロール');
            button.addEventListener('click', () => {
                if (button.getAttribute('aria-disabled') === 'true') return;
                const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
                track.scrollBy({ left: direction * Math.max(1, track.clientWidth * .85), behavior: reduced ? 'auto' : 'smooth' });
            });
            return button;
        };
        const prev = makeArrow('‹', -1);
        const next = makeArrow('›', 1);
        controls.append(prev, next);
        head.append(controls);
        section.append(head, track);

        for (const item of items) {
            const button = el('button', 'history-tile');
            button.type = 'button';
            button.setAttribute('aria-label', item.card.name + (entry.type === 'pack' ? 'の詳細' : 'の調整前後'));
            button.setAttribute('aria-haspopup', 'dialog');
            if (item.token) {
                const face = el('span', 'history-token-face');
                face.append(el('span', '', item.card.name));
                button.append(face);
            } else {
                button.append(putImage(item.card, '', true, entry.snapshot));
            }
            button.addEventListener('click', () => showCard(entry, item, button));
            track.append(button);
        }

        const update = () => {
            const end = track.scrollWidth - track.clientWidth;
            controls.hidden = end <= 1;
            track.classList.toggle('is-scrollable', end > 1);
            prev.setAttribute('aria-disabled', String(track.scrollLeft <= 1));
            next.setAttribute('aria-disabled', String(track.scrollLeft >= end - 1));
        };
        track.addEventListener('scroll', update, { passive: true });
        new ResizeObserver(update).observe(track);
        bindCardRowDrag(track);
        return section;
    }

    function buildList(list, entry) {
        if (!entry.items.length) {
            list.append(el('p', 'history-note', '表示できるカードがありません。'));
            return;
        }
        // 図鑑の通常順を使い、調整カードは調整後のデータを基準にする。
        const sortedItems = [...entry.items].sort((a, b) => Number(!!a.token) - Number(!!b.token)
            || (a.token ? a.card.name.localeCompare(b.card.name, 'ja') : window.compareCards(a.card, b.card)));
        // 10枚までは種族の見出しを付けず、共通の横一列で表示する。
        if (sortedItems.length <= 10) {
            list.append(makeCardRow(entry, sortedItems));
            return;
        }
        const byRace = new Map();
        for (const item of sortedItems) {
            const race = item.card.race || 'その他';
            if (!byRace.has(race)) byRace.set(race, []);
            byRace.get(race).push(item);
        }
        const order = [...RACE_ORDER, ...[...byRace.keys()].filter(race => !RACE_ORDER.includes(race)).sort()];
        for (const race of order) {
            if (byRace.has(race)) list.append(makeCardRow(entry, byRace.get(race), race));
        }
    }

    // 画面に近づいた調整だけ、更新済みの画像を優先して最大4枚表示する。
    const adjustmentPreviews = new WeakMap();
    const previewObserver = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) continue;
            previewObserver.unobserve(target);
            const { entry, preview } = adjustmentPreviews.get(target);
            loadCardsForEntry(entry).then(async items => {
                const candidates = items.filter(item => !item.token).sort((a, b) => window.compareCards(a.card, b.card));
                const updated = await Promise.all(candidates.map(item =>
                    window.isCardImageUpdated(item.card, { snapshotDate: entry.snapshot })));
                const updatedCards = candidates.filter((item, i) => updated[i]);
                const visible = (updatedCards.length ? updatedCards : candidates).slice(0, 4);
                if (!visible.length) return;
                for (const item of visible) {
                    const label = item.card.name + 'の調整前後を比較';
                    const button = el('button', 'history-adjustment-thumb');
                    button.type = 'button';
                    button.title = label;
                    button.setAttribute('aria-label', label);
                    button.setAttribute('aria-haspopup', 'dialog');
                    button.append(putImage(item.card, '', true, entry.snapshot));
                    button.addEventListener('click', () => showCard(entry, item, button));
                    preview.append(button);
                }
                const remaining = items.length - visible.length;
                if (remaining > 0) {
                    const label = 'ほか' + remaining + '枚';
                    const more = el('button', 'history-adjustment-more', label);
                    more.type = 'button';
                    more.setAttribute('aria-label', label + 'を含む調整カード一覧を開く');
                    more.addEventListener('click', () => {
                        const details = target.querySelector('.history-details');
                        details.open = true;
                        details.querySelector('summary').focus();
                    });
                    preview.append(more);
                }
                preview.hidden = false;
            }).catch(() => {
                // 小画像が取得できなくても、既存の開閉操作から再試行できる。
            });
        }
    }, { rootMargin: '160px 0px' });

    function makeEntry(entry) {
        const item = el('article', 'history-entry');
        const pack = entry.type === 'pack';
        if (pack && entry.key) item.dataset.pack = entry.key;
        if (entry.type === 'adjustment' && entry.count > 0) {
            const preview = el('div', 'history-adjustment-preview');
            preview.hidden = true;
            preview.setAttribute('role', 'group');
            preview.setAttribute('aria-label', '調整カードの一部');
            item.append(preview);
            adjustmentPreviews.set(item, { entry, preview });
            previewObserver.observe(item);
        }
        const meta = el('div', 'history-meta');
        const date = el('time', '', entry.date.replaceAll('-', '.'));
        date.dateTime = entry.date;
        meta.append(date, el('span', 'history-type history-type--' + entry.type, pack ? '新カード' : 'カード調整'));
        if (!pack && entry.date > japanToday()) meta.append(el('span', 'history-status', '適用予定'));
        item.append(meta, el('h2', '', entry.title));
        item.append(el('p', 'history-note', pack ? [entry.seriesLabel, '収録' + entry.count + '枚'].filter(Boolean).join('・') :
            '調整カード ' + entry.count + '枚' + (entry.partial ? '（調整全体の一部）' : '')));
        if (pack && entry.banner?.startsWith('img/')) {
            const banner = el('img', 'history-banner');
            banner.alt = '';
            banner.src = entry.banner;
            banner.addEventListener('error', () => banner.remove(), { once: true });
            item.append(banner);
        }
        const comment = entry.comment;
        if (typeof comment === 'string' && comment.trim()) {
            const note = el('aside', 'history-comment');
            note.append(el('strong', '', 'モスロギアのひとこと'), el('p', '', comment));
            item.append(note);
        }
        if (entry.type === 'adjustment') {
            const results = el('div', 'history-search-results');
            results.hidden = true;
            item.append(results);
        }
        item.append(cardList(entry));
        return item;
    }

    // 必要になったカードの版データを取得し、同じ版は再利用する。
    function snapshot(version) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(version)) throw new Error('カード版の日付が不正です');
        if (!snapshots.has(version)) {
            snapshots.set(version, json('cards_' + version + '.json').then(
                cards => new Map(cards.map(card => [String(card.cd), card]))
            ).catch(error => {
                snapshots.delete(version);
                throw error;
            }));
        }
        return snapshots.get(version);
    }

    async function loadCardsForEntry(entry) {
        if (entry.type === 'pack') {
            const cards = await snapshot(entry.snapshot);
            return [...cards.values()].filter(card => window.getPackEnName(card.pack_name) === entry.packName)
                .map(card => ({ card }));
        }
        adjustmentsPromise ||= json('card_adjustments.json').catch(error => {
            adjustmentsPromise = null;
            throw error;
        });
        const [index, before, after] = await Promise.all([adjustmentsPromise, snapshot(entry.before), snapshot(entry.snapshot)]);
        const ids = index.adjustments.find(row => row.date === entry.key)?.cards || [];
        return ids.map(id => ({ before: before.get(String(id)), card: after.get(String(id)) }))
            .filter(item => item.before && item.card)
            .concat((entry.tokens || []).map(item => ({ ...item, token: true })));
    }

    // 月の先頭を移動先にし、同じ年月の項目は目次に一度だけ表示する。
    function makeMonthIndex(groups) {
        for (const [year, months] of groups) {
            const group = el('div', 'history-index-year');
            const list = el('ul', 'history-index-months');
            for (const [month, target] of months) {
                const row = el('li');
                const link = el('a', '', Number(month) + '月');
                link.href = '#' + target.id;
                link.setAttribute('aria-label', year + '年' + Number(month) + '月へ移動');
                link.addEventListener('click', event => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    indexToggle.setAttribute('aria-expanded', 'false');
                    target.focus({ preventScroll: true });
                    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
                    // 動きを減らす設定では、アニメーションを使わずに移動する。
                    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    target.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' });
                });
                row.append(link);
                list.append(row);
            }
            group.append(el('h3', '', year + '年'), list);
            indexLinks.append(group);
        }
    }

    function renderTimeline(entries) {
        const filters = document.querySelector('#history-filters');
        const filterStatus = document.querySelector('#history-filter-status');
        const buttons = [...filters.querySelectorAll('[data-history-filter]')];
        const items = entries.map(entry => ({ entry, item: makeEntry(entry) }));
        const noResults = el('p', 'history-note', 'この種類の年表項目はありません。');
        timeline.replaceChildren(...items.map(({ item }) => item), noResults);

        const searchForm = document.querySelector('#history-search');
        const searchInput = document.querySelector('#history-search-input');
        const searchClear = document.querySelector('#history-search-clear');
        const searchStatus = document.querySelector('#history-search-status');
        const desktopSearch = document.querySelector('#history-desktop-search');
        const desktopLayout = window.matchMedia('(min-width: 1025px)');
        // 同じ入力欄を移し、画面幅が変わっても検索語と結果を引き継ぐ。
        const placeSearch = () => {
            const active = searchForm.contains(document.activeElement) ? document.activeElement : null;
            if (desktopLayout.matches) desktopSearch.append(searchForm);
            else {
                indexLinks.before(searchForm);
                if (active) indexToggle.setAttribute('aria-expanded', 'true');
            }
            active?.focus({ preventScroll: true });
        };
        placeSearch();
        desktopLayout.addEventListener('change', placeSearch);
        let currentType = 'all';
        let searchRequest = 0;
        let adjustedCards;
        let searchMatches = null;

        function normalizeCardName(value) {
            return String(value ?? '').normalize('NFKC').toLowerCase()
                .replace(/[\u30a1-\u30f6]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60))
                .replace(/\s+/g, '');
        }

        function resetSearch(type) {
            searchRequest += 1;
            searchMatches = null;
            searchInput.value = '';
            searchClear.hidden = true;
            searchStatus.textContent = '';
            updateFilter(type);
        }

        searchInput.addEventListener('input', () => {
            searchClear.hidden = !searchInput.value && !searchMatches;
            if (!searchInput.value) resetSearch(currentType);
        });
        searchClear.addEventListener('click', () => {
            resetSearch(currentType);
            searchInput.focus();
        });
        searchForm.addEventListener('submit', async event => {
            event.preventDefault();
            const query = normalizeCardName(searchInput.value);
            if (!query) {
                resetSearch(currentType);
                return;
            }
            const request = ++searchRequest;
            searchClear.hidden = false;
            searchStatus.textContent = '調整履歴を検索中…';
            // 検索を使ったときだけ全調整を取得し、カード版は既存の表示と共有する。
            adjustedCards ||= Promise.all(entries.filter(entry => entry.type === 'adjustment')
                .map(async entry => [entry, await loadCardsForEntry(entry)]))
                .catch(error => {
                    adjustedCards = null;
                    throw error;
                });
            try {
                const results = await adjustedCards;
                if (request !== searchRequest) return;
                searchMatches = new Map();
                for (const [entry, cards] of results) {
                    const matches = cards.filter(({ card, before }) =>
                        [card.name, before.name].some(name => normalizeCardName(name).includes(query)));
                    if (matches.length) searchMatches.set(entry, matches.sort((a, b) => Number(!!a.token) - Number(!!b.token)
                        || (a.token ? a.card.name.localeCompare(b.card.name, 'ja') : window.compareCards(a.card, b.card))));
                }
                const count = updateFilter('adjustment', false);
                searchStatus.textContent = count ? count + '件の調整が見つかりました。' : '該当する調整カードはありません。';
            } catch {
                if (request === searchRequest) searchStatus.textContent = '検索できませんでした。もう一度お試しください。';
            }
        });

        // 展開状態を保ったまま、表示中の項目と年月の目次を揃える。
        function applyFilter(type) {
            const groups = new Map();
            let visibleCount = 0;
            for (const { entry, item } of items) {
                const matching = searchMatches?.get(entry);
                item.hidden = searchMatches ? !matching : type !== 'all' && entry.type !== type;
                item.classList.toggle('is-search-result', Boolean(matching));
                const result = item.querySelector('.history-search-results');
                if (result) {
                    result.hidden = !matching;
                    result.replaceChildren();
                    for (const cardItem of matching || []) {
                        const open = el('button', '', cardItem.card.name + 'を比較');
                        open.type = 'button';
                        open.setAttribute('aria-haspopup', 'dialog');
                        open.addEventListener('click', () => showCard(entry, cardItem, open));
                        result.append(open);
                    }
                }
                item.removeAttribute('id');
                item.removeAttribute('tabindex');
                if (item.hidden) continue;
                visibleCount += 1;
                const match = /^(\d{4})-(0[1-9]|1[0-2])-\d{2}$/.exec(entry.date);
                if (!match) continue;
                const [, year, month] = match;
                if (!groups.has(year)) groups.set(year, new Map());
                const months = groups.get(year);
                if (!months.has(month)) {
                    item.id = 'history-month-' + year + '-' + month;
                    item.tabIndex = -1;
                    months.set(month, item);
                }
            }

            noResults.textContent = searchMatches ? '該当する調整カードはありません。' : 'この種類の年表項目はありません。';
            noResults.hidden = visibleCount > 0;
            for (const button of buttons) {
                button.setAttribute('aria-pressed', String(button.dataset.historyFilter === type));
            }
            indexLinks.querySelectorAll('.history-index-year').forEach(group => group.remove());
            makeMonthIndex(groups);
            indexLinks.hidden = !groups.size;
            return visibleCount;
        }

        applyFilter('all');
        index.hidden = false;
        const header = document.querySelector('.main-header');
        const page = document.querySelector('.history-page');
        // 固定ヘッダーがある場合だけ、その高さの分だけ下に追従させる。
        const updateHeaderOffset = () => {
            const position = getComputedStyle(header).position;
            const height = position === 'fixed' || position === 'sticky' ? header.offsetHeight : 0;
            page.style.setProperty('--history-header-offset', height + 'px');
        };
        updateHeaderOffset();
        new ResizeObserver(updateHeaderOffset).observe(header);
        window.addEventListener('resize', updateHeaderOffset);
        indexToggle.addEventListener('click', () => {
            const isOpen = indexToggle.getAttribute('aria-expanded') === 'true';
            indexToggle.setAttribute('aria-expanded', String(!isOpen));
        });
        function updateFilter(type, announce = true) {
            currentType = type;
            const count = applyFilter(type);
            const label = buttons.find(button => button.dataset.historyFilter === type).textContent;
            document.querySelector('#history-filter-current').textContent = label;
            filterStatus.textContent = announce ? label + '：' + count + '件' : '';
            // 表示対象から外れた月へのリンクは、そのまま残さない。
            if (/^#history-month-\d{4}-\d{2}$/.test(location.hash) && !document.getElementById(location.hash.slice(1))) {
                history.replaceState(history.state, '', location.pathname + location.search);
            }
            return count;
        }

        for (const button of buttons) {
            button.addEventListener('click', () => {
                if (button.getAttribute('aria-pressed') === 'true' && !searchInput.value && !searchMatches) return;
                resetSearch(button.dataset.historyFilter);
            });
        }

        // 外部リンクや再読み込みでは、年表の読み込み後に移動する。
        if (/^#history-month-\d{4}-\d{2}$/.test(location.hash)) {
            document.getElementById(location.hash.slice(1))?.scrollIntoView();
        }
    }

    async function init() {
        try {
            const data = await json('history-data.json');
            if (!Array.isArray(data.entries)) throw new Error('年表データの形式が不正です');
            if (data.entries.length) renderTimeline(data.entries);
            else timeline.replaceChildren(el('p', 'history-note', '掲載中の年表項目はありません。'));
        } catch (error) {
            const message = el('p', 'history-note', '年表を読み込めませんでした。ページを再読み込みしてください。');
            message.setAttribute('role', 'alert');
            timeline.replaceChildren(message);
            console.error('年表の読み込みに失敗しました', error);
        }
    }

    init();
})();
