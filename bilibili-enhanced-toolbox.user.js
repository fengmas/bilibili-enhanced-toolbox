// ==UserScript==
// @name         哔哩哔哩增强工具箱
// @author       平凡的世界
// @description  优化B站界面，提供后台预加载、广告清理与可配置的“最常访问”选择
// @version      1.1
// @match        https://www.bilibili.com/*
// @match        https://space.bilibili.com/*
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    const AD_CARD_MARKER = 'data-bilibili-toolbox-ad-hidden';
    const AD_MARKERS = '.bili-video-card__stats--text, .bili-video-card__stats';
    const SETTINGS_KEY = 'bilibili-toolbox-settings-v1';
    const SETTING_RULES = Object.freeze({
        removeAds: { defaultValue: true },
        preferMostVisited: { defaultValue: true },
        autoPreload: { defaultValue: true },
        preloadRows: { defaultValue: 20, minimum: 1, maximum: 100 },
        preloadTriggerScreens: { defaultValue: 2, minimum: 1, maximum: 10 },
        preloadDelayMs: { defaultValue: 1500, minimum: 500, maximum: 10000 }
    });

    const normalizeSetting = (name, value) => {
        const rule = SETTING_RULES[name];
        if (!rule) throw new Error(`Unknown setting: ${name}`);
        if (rule.minimum === undefined) {
            return typeof value === 'boolean' ? value : rule.defaultValue;
        }

        const number = Number(value);
        if (!Number.isFinite(number)) return rule.defaultValue;
        return Math.min(
            rule.maximum,
            Math.max(rule.minimum, Math.round(number))
        );
    };

    const normalizeSettings = input => {
        const value = input && typeof input === 'object' ? input : {};
        const settings = {};
        Object.keys(SETTING_RULES).forEach(name => {
            settings[name] = normalizeSetting(name, value[name]);
        });
        return settings;
    };

    // ===== 样式优化模块 =====
    const styleOptimization = () => {
        const style = `
            #notice, #slide_ad, .btn-ad, .img-ad, .ad-report, .adblock-tips, .adcard,
            .b-footer-wrap > .split-line, .other-link, .footer-icons, .international-footer,
            .recommended-swipe, .act-end, .act-now, .eva-banner,
            .bpx-player-error-sign, .bpx-player-toast-wrap,
            .container > .bili-video-card:not(.enable-no-interest),
            .container > .floor-single-card,
            .container > .grid-anchor,
            .download-entry, .feed-roll-btn, .flexible-roll-btn-inner > .btn-text,
            .left-entry > .v-popover-wrap:not(:has(>a)), .vip-entry-containter, .vip-wrap,
            .video-ai-assistant-badge, .video-page-game-card-small, .video-tool-more,
            [class^=bili-live-card], [class^=paybar_container],
            div.bili-feed-card:has(>div[class^=bili-live-card]),
            [class^=areaLimitPop_content],
            [${AD_CARD_MARKER}="true"] {
                display: none !important;
            }

            /* 稍微优化一下布局 */
            .home-zone { margin-top: 20px !important; }
            .bili-video-card { transition: all 0.3s ease !important; }
            .bili-video-card:hover { transform: translateY(-5px) !important; }
        `;

        GM_addStyle(style);
    };

    // ===== 视频广告清理模块 =====
    const adCleaner = settings => {
        const normalizeText = value => String(value || '').replace(/\s+/g, '');
        const isAdMarker = marker => {
            const text = normalizeText(marker.textContent);
            return text === '广告' || text === '推广';
        };

        const hideAdCard = marker => {
            const videoCard = marker.closest('.bili-video-card');
            if (!videoCard) return;

            // 隐藏最外层网格单元；其余卡片由 CSS Grid 跨行前移补位。
            const card = videoCard.closest('.feed-card')
                || videoCard.closest('.bili-feed-card')
                || videoCard;
            if (card.getAttribute(AD_CARD_MARKER) === 'true') return;

            card.setAttribute(AD_CARD_MARKER, 'true');
        };

        const clearHiddenCards = () => {
            document.querySelectorAll(`[${AD_CARD_MARKER}="true"]`).forEach(card => {
                card.removeAttribute(AD_CARD_MARKER);
            });
        };

        const scanAds = () => {
            if (!settings.removeAds) {
                clearHiddenCards();
                return;
            }

            document.querySelectorAll(AD_MARKERS).forEach(marker => {
                if (isAdMarker(marker)) hideAdCard(marker);
            });
        };

        scanAds();
        return { scanAds };
    };

    // ===== 最常访问单次选择模块 =====
    const smartClicker = settings => {
        const TARGET_TEXT = '最常访问';
        const routeKey = () => `${location.pathname}${location.search}`;
        const isTargetPage = () => /\/relation\/follow|\/fans\/follow/.test(location.pathname);
        const findTargetButton = () => [...document.querySelectorAll('.be-radio, .radio-filter__item')]
            .find(button => button.textContent.includes(TARGET_TEXT));

        let lastRoute = routeKey();
        let selectedRoute = '';

        const selectOnce = () => {
            const currentRoute = routeKey();
            if (currentRoute !== lastRoute) {
                lastRoute = currentRoute;
                selectedRoute = '';
            }

            if (
                !settings.preferMostVisited ||
                !isTargetPage() ||
                selectedRoute === currentRoute
            ) {
                return;
            }

            const button = findTargetButton();
            if (!button) return;

            // 先记录已处理路由，按钮触发的 DOM 变化不会再次进入点击逻辑。
            selectedRoute = currentRoute;
            button.click();
        };

        return {
            selectOnce,
            refresh(changedSetting) {
                if (changedSetting === 'preferMostVisited') {
                    selectedRoute = '';
                }
                selectOnce();
            }
        };
    };

    // ===== 首页后台预加载模块 =====
    const autoPreloader = settings => {
        const PRELOAD_PAGE_PATHS = new Set(['/', '/index.html']);

        let runToken = 0;
        let running = false;
        let activePage = '';
        let cancelDelay = null;
        let armed = true;
        let hasUserScrolled = false;
        let batchEndY = 0;

        const pageKey = () => {
            if (!PRELOAD_PAGE_PATHS.has(location.pathname)) return '';
            return location.pathname;
        };

        const getFeedContainer = () => {
            const anchor = document.querySelector('.feed2 .load-more-anchor');
            return anchor ? anchor.closest('.container') : null;
        };

        const countCards = container => [...container.querySelectorAll('.bili-feed-card')]
            .filter(card => !card.closest(`[${AD_CARD_MARKER}="true"]`))
            .length;

        const getColumnCount = container => {
            const columns = getComputedStyle(container).gridTemplateColumns;
            return Math.max(1, columns.split(/\s+/).filter(Boolean).length);
        };

        const wait = (milliseconds, token) => new Promise(resolve => {
            const timer = setTimeout(() => {
                cancelDelay = null;
                resolve(token === runToken);
            }, milliseconds);

            cancelDelay = () => {
                clearTimeout(timer);
                cancelDelay = null;
                resolve(false);
            };
        });

        const disarm = () => {
            armed = false;
            batchEndY = window.scrollY;
        };

        const cancelRun = () => {
            runToken += 1;
            running = false;
            if (cancelDelay) cancelDelay();
            disarm();
        };

        const isNearPageBottom = () => {
            const remainingDistance = document.documentElement.scrollHeight
                - window.innerHeight
                - window.scrollY;
            return remainingDistance <= window.innerHeight * settings.preloadTriggerScreens;
        };

        const triggerNativeLoad = async (container, token, beforeCount) => {
            const anchor = container.querySelector('.load-more-anchor');
            if (!anchor) return { keepRunning: true, grew: false };

            const previousStyle = {
                transform: anchor.style.transform,
                opacity: anchor.style.opacity,
                pointerEvents: anchor.style.pointerEvents
            };
            const rect = anchor.getBoundingClientRect();

            if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
                const targetTop = window.innerHeight * 0.65;
                const offset = targetTop - rect.top;
                anchor.style.transform = [
                    previousStyle.transform,
                    `translateY(${offset}px)`
                ].filter(Boolean).join(' ');
                anchor.style.opacity = '0';
                anchor.style.pointerEvents = 'none';
            }

            const startedAt = performance.now();
            const timeout = Math.max(5000, settings.preloadDelayMs);
            let grew = false;
            let keepRunning = true;

            window.dispatchEvent(new Event('scroll'));
            try {
                while (
                    token === runToken &&
                    performance.now() - startedAt < timeout
                ) {
                    if (countCards(getFeedContainer() || container) > beforeCount) {
                        grew = true;
                        break;
                    }

                    const remaining = Math.max(1, timeout - (performance.now() - startedAt));
                    if (!await wait(Math.min(150, remaining), token)) {
                        keepRunning = false;
                        break;
                    }
                }

                const elapsed = performance.now() - startedAt;
                if (keepRunning && elapsed < settings.preloadDelayMs) {
                    keepRunning = await wait(settings.preloadDelayMs - elapsed, token);
                }
            } finally {
                if (anchor.isConnected) {
                    anchor.style.transform = previousStyle.transform;
                    anchor.style.opacity = previousStyle.opacity;
                    anchor.style.pointerEvents = previousStyle.pointerEvents;
                }
            }

            return { keepRunning, grew };
        };

        const runPreload = async token => {
            running = true;
            armed = false;

            try {
                const container = getFeedContainer();
                if (!container) return;

                const targetCount = countCards(container)
                    + settings.preloadRows * getColumnCount(container);
                let attempts = 0;
                let stagnant = 0;

                while (
                    token === runToken &&
                    attempts < Math.min(50, settings.preloadRows + 5) &&
                    countCards(getFeedContainer() || container) < targetCount
                ) {
                    const currentContainer = getFeedContainer() || container;
                    const before = countCards(currentContainer);
                    const result = await triggerNativeLoad(currentContainer, token, before);

                    if (!result.keepRunning) return;

                    const after = countCards(getFeedContainer() || currentContainer);
                    attempts += 1;
                    stagnant = result.grew || after > before ? 0 : stagnant + 1;
                    if (stagnant >= 2) return;
                }
            } finally {
                if (token === runToken) {
                    running = false;
                    disarm();
                }
            }
        };

        const maybeTrigger = () => {
            const currentPage = pageKey();

            if (currentPage !== activePage) {
                cancelRun();
                activePage = currentPage;
                hasUserScrolled = false;
                armed = true;
                batchEndY = window.scrollY;
            }

            if (
                !currentPage ||
                !settings.autoPreload ||
                !hasUserScrolled ||
                running ||
                !armed ||
                !getFeedContainer() ||
                !isNearPageBottom()
            ) {
                return;
            }

            armed = false;
            const token = ++runToken;
            void runPreload(token);
        };

        const handleScroll = () => {
            hasUserScrolled = true;

            const rearmDistance = Math.max(200, window.innerHeight * 0.5);
            if (
                !running &&
                !armed &&
                window.scrollY - batchEndY >= rearmDistance
            ) {
                armed = true;
            }

            maybeTrigger();
        };

        document.addEventListener('scroll', handleScroll, {
            passive: true,
            capture: true
        });

        return {
            maybeTrigger,
            refresh(changedSetting) {
                if (![
                    'autoPreload',
                    'preloadRows',
                    'preloadTriggerScreens',
                    'preloadDelayMs'
                ].includes(changedSetting)) {
                    return;
                }

                cancelRun();
                if (settings.autoPreload) {
                    armed = true;
                    batchEndY = window.scrollY;
                    maybeTrigger();
                }
            }
        };
    };

    // ===== 设置面板模块 =====
    const settingsPanel = (settings, onChange) => {
        const HOST_ID = 'bilibili-toolbox-settings-host';
        if (document.getElementById(HOST_ID)) return;

        const host = document.createElement('div');
        host.id = HOST_ID;
        host.style.cssText = [
            'all: initial',
            'position: fixed',
            'inset: 0',
            'z-index: 2147483647',
            'pointer-events: none'
        ].join(';');

        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = `
            <style>
                :host {
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                }
                [hidden] {
                    display: none !important;
                }
                .launcher {
                    position: fixed;
                    right: 18px;
                    bottom: 18px;
                    width: 44px;
                    height: 44px;
                    border: 1px solid #cbd5e1;
                    border-radius: 50%;
                    background: #ffffff;
                    color: #0f172a;
                    box-shadow: 0 6px 20px rgba(15, 23, 42, 0.18);
                    cursor: pointer;
                    font-size: 22px;
                    line-height: 1;
                    pointer-events: auto;
                }
                .launcher:hover,
                .launcher:focus-visible {
                    border-color: #00a1d6;
                    color: #0089b8;
                    outline: none;
                }
                .panel {
                    position: fixed;
                    right: 18px;
                    bottom: 72px;
                    width: min(336px, calc(100vw - 36px));
                    box-sizing: border-box;
                    border: 1px solid #dbe3ec;
                    border-radius: 8px;
                    background: #ffffff;
                    color: #172033;
                    box-shadow: 0 18px 50px rgba(15, 23, 42, 0.24);
                    overflow: hidden;
                    pointer-events: auto;
                }
                .panel-header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    padding: 14px 16px;
                    border-bottom: 1px solid #e8edf3;
                }
                .panel-title {
                    margin: 0;
                    font-size: 15px;
                    font-weight: 600;
                    letter-spacing: 0;
                }
                .close {
                    width: 30px;
                    height: 30px;
                    border: 0;
                    border-radius: 6px;
                    background: transparent;
                    color: #526077;
                    cursor: pointer;
                    font-size: 22px;
                    line-height: 1;
                }
                .close:hover,
                .close:focus-visible {
                    background: #eef3f7;
                    color: #172033;
                    outline: none;
                }
                .panel-body {
                    display: grid;
                    gap: 2px;
                    padding: 8px 16px 14px;
                }
                .setting-row,
                .number-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 16px;
                    min-height: 48px;
                    font-size: 14px;
                }
                .number-row {
                    border-top: 1px solid #eef2f6;
                }
                .number-row[data-disabled="true"] {
                    color: #94a3b8;
                }
                .toggle {
                    position: relative;
                    width: 40px;
                    height: 22px;
                    flex: 0 0 auto;
                    margin: 0;
                    border: 0;
                    border-radius: 999px;
                    background: #cbd5e1;
                    appearance: none;
                    cursor: pointer;
                    transition: background 0.15s ease;
                }
                .toggle::after {
                    content: "";
                    position: absolute;
                    top: 3px;
                    left: 3px;
                    width: 16px;
                    height: 16px;
                    border-radius: 50%;
                    background: #ffffff;
                    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.28);
                    transition: transform 0.15s ease;
                }
                .toggle:checked {
                    background: #00a1d6;
                }
                .toggle:checked::after {
                    transform: translateX(18px);
                }
                .toggle:focus-visible {
                    outline: 2px solid #006b91;
                    outline-offset: 2px;
                }
                input[type="number"] {
                    width: 72px;
                    height: 32px;
                    box-sizing: border-box;
                    border: 1px solid #cbd5e1;
                    border-radius: 6px;
                    background: #ffffff;
                    color: #172033;
                    font: inherit;
                    text-align: right;
                    padding: 0 8px;
                }
                input[type="number"]:focus {
                    border-color: #00a1d6;
                    outline: 2px solid rgba(0, 161, 214, 0.2);
                }
                input[type="number"]:disabled {
                    background: #f1f5f9;
                    color: #94a3b8;
                    cursor: not-allowed;
                }
            </style>
            <button
                class="launcher"
                type="button"
                aria-label="打开哔哩哔哩增强工具箱设置"
                aria-expanded="false"
                title="增强工具箱设置"
            >⚙</button>
            <section
                class="panel"
                role="dialog"
                aria-modal="false"
                aria-labelledby="bilibili-toolbox-panel-title"
                hidden
            >
                <header class="panel-header">
                    <h2 class="panel-title" id="bilibili-toolbox-panel-title">增强工具箱设置</h2>
                    <button class="close" type="button" aria-label="关闭设置" title="关闭">×</button>
                </header>
                <div class="panel-body">
                    <label class="setting-row">
                        <span>清理推荐广告卡片</span>
                        <input class="toggle" type="checkbox" data-setting="removeAds">
                    </label>
                    <label class="setting-row">
                        <span>自动选择“最常访问”</span>
                        <input class="toggle" type="checkbox" data-setting="preferMostVisited">
                    </label>
                    <label class="setting-row">
                        <span>自动预加载视频</span>
                        <input class="toggle" type="checkbox" data-setting="autoPreload">
                    </label>
                    <label class="number-row" data-preload-field>
                        <span>每次预加载行数</span>
                        <input
                            type="number"
                            data-setting="preloadRows"
                            min="1"
                            max="100"
                            step="1"
                            inputmode="numeric"
                            aria-label="每次滚动触发的预加载视频行数"
                        >
                    </label>
                    <label class="number-row" data-preload-field>
                        <span>触发距离（屏）</span>
                        <input
                            type="number"
                            data-setting="preloadTriggerScreens"
                            min="1"
                            max="10"
                            step="1"
                            inputmode="numeric"
                            aria-label="距离页面底部多少屏时触发预加载"
                        >
                    </label>
                    <label class="number-row" data-preload-field>
                        <span>加载间隔（秒）</span>
                        <input
                            type="number"
                            data-setting="preloadDelayMs"
                            data-scale="1000"
                            min="0.5"
                            max="10"
                            step="0.5"
                            inputmode="decimal"
                            aria-label="每次后台触发预加载后的等待秒数"
                        >
                    </label>
                </div>
            </section>
        `;

        const launcher = shadow.querySelector('.launcher');
        const panel = shadow.querySelector('.panel');
        const closeButton = shadow.querySelector('.close');
        const controls = shadow.querySelectorAll('[data-setting]');
        const preloadFields = shadow.querySelectorAll('[data-preload-field]');

        const syncControls = () => {
            controls.forEach(control => {
                const name = control.dataset.setting;
                if (control.type === 'checkbox') {
                    control.checked = settings[name];
                    return;
                }

                const scale = Number(control.dataset.scale || 1);
                control.value = String(settings[name] / scale);
                control.disabled = !settings.autoPreload;
            });
            preloadFields.forEach(row => {
                row.dataset.disabled = String(!settings.autoPreload);
            });
        };

        const updateSetting = (name, value) => {
            if (settings[name] === value) {
                syncControls();
                return;
            }

            settings[name] = value;
            GM_setValue(SETTINGS_KEY, settings);
            onChange(name);
            syncControls();
        };

        shadow.addEventListener('change', event => {
            const control = event.target.closest('[data-setting]');
            if (!control) return;

            const name = control.dataset.setting;
            const scale = Number(control.dataset.scale || 1);
            const value = control.type === 'checkbox'
                ? control.checked
                : Number(control.value) * scale;
            updateSetting(name, normalizeSetting(name, value));
        });

        const setPanelOpen = open => {
            panel.hidden = !open;
            launcher.setAttribute('aria-expanded', String(open));
            if (open) shadow.querySelector('.toggle').focus();
        };

        shadow.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (button === launcher) {
                setPanelOpen(panel.hidden);
            } else if (button === closeButton) {
                setPanelOpen(false);
                launcher.focus();
            }
        });

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !panel.hidden) {
                setPanelOpen(false);
                launcher.focus();
            }
        });

        syncControls();
        document.documentElement.appendChild(host);
    };

    const settings = normalizeSettings(GM_getValue(SETTINGS_KEY, null));
    const cleaner = adCleaner(settings);
    const clicker = smartClicker(settings);
    const preloader = autoPreloader(settings);

    settingsPanel(settings, changedSetting => {
        cleaner.scanAds();
        clicker.refresh(changedSetting);
        preloader.refresh(changedSetting);
    });

    styleOptimization();

    const runChecks = () => {
        cleaner.scanAds();
        clicker.selectOnce();
        preloader.maybeTrigger();
    };

    new MutationObserver(runChecks).observe(document.documentElement || document, {
        childList: true,
        subtree: true,
        characterData: true
    });
    setInterval(runChecks, 500);
    runChecks();
})();
