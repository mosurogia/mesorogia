(() => {
    'use strict';

    // ティア表と戦績ページで同じ時期のデッキ見出し画像を探す。
    function normalizeImageFileName(value) {
        return String(value || '')
            .trim()
            .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    }

    const TIER_IMAGE_DIRECTORY = 'img/tier/';
    const DEFAULT_TIER_IMAGE_PERIOD = '2026-05-2nd-week';


    function appendWebpExtension(fileName) {
        return fileName.endsWith('.webp') ? fileName : `${fileName}.webp`;
    }

    function getTierEnvironmentParts(item) {
        const environmentId = String(item && item.environmentId || '').trim();
        const match = environmentId.match(/^(\d{4})_(\d{2})_w(\d+)$/i);
        if (!match) return null;

        return {
            year: Number(match[1]),
            month: Number(match[2]),
            week: Number(match[3])
        };
    }

    function getTierImagePeriod(item) {
        const parts = getTierEnvironmentParts(item);
        if (!parts) return '';

        const week = parts.week;
        const suffix = week === 1 ? 'st' : week === 2 ? 'nd' : week === 3 ? 'rd' : 'th';
        return `${parts.year}-${String(parts.month).padStart(2, '0')}-${week}${suffix}-week`;
    }

    function compareTierEnvironmentParts(a, b) {
        return a.year - b.year || a.month - b.month || a.week - b.week;
    }

    function getTierImagePeriodsThrough(item, environments) {
        const currentParts = getTierEnvironmentParts(item);
        if (!currentParts) return [];

        const periods = environments
            .map((environment) => ({
                environment,
                parts: getTierEnvironmentParts(environment)
            }))
            .filter((entry) => entry.parts && compareTierEnvironmentParts(entry.parts, currentParts) <= 0)
            .sort((a, b) => compareTierEnvironmentParts(b.parts, a.parts))
            .map((entry) => getTierImagePeriod(entry.environment))
            .filter(Boolean);

        return [...new Set([getTierImagePeriod(item), ...periods])];
    }

    function getTierImageSources(item, deckName, environments = []) {
        const configuredFile = String(item && item.imageFile || '')
            .trim()
            .replace(/^img\/tier\//, '')
            .replace(/^img\//, '')
            .replace(/\\/g, '/');
        const normalizedDeckName = normalizeImageFileName(deckName);
        const environmentPeriods = getTierImagePeriodsThrough(item, environments);
        const sources = [];

        if (configuredFile && !configuredFile.split('/').some(part => !part || part === '.' || part === '..')) {
            if (configuredFile.includes('/')) {
                sources.push(`${TIER_IMAGE_DIRECTORY}${appendWebpExtension(configuredFile)}`);
            } else {
                environmentPeriods.forEach((period) => {
                    sources.push(`${TIER_IMAGE_DIRECTORY}${period}/${appendWebpExtension(configuredFile)}`);
                });
                sources.push(`img/${appendWebpExtension(configuredFile)}`);
            }
        }

        environmentPeriods.forEach((period) => {
            sources.push(`${TIER_IMAGE_DIRECTORY}${period}/${normalizedDeckName}.webp`);
        });
        sources.push(`${TIER_IMAGE_DIRECTORY}${DEFAULT_TIER_IMAGE_PERIOD}/${normalizedDeckName}.webp`);
        sources.push(`img/${normalizedDeckName}.webp`);
        return [...new Set(sources)];
    }

    window.TierImageSources = { get: getTierImageSources };
})();
