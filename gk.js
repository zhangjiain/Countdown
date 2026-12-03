const BEIJING_OFFSET = 8 * 60 * 60 * 1000;
const SECONDS_PER_DAY = 24 * 60 * 60;
const SECONDS_PER_HOUR = 60 * 60;
const QUOTE_URL = 'https://v1.hitokoto.cn/?c=d&c=i&max_length=42';
const BING_ORIGIN = 'https://cn.bing.com';
const BING_ARCHIVE_URL = `${BING_ORIGIN}/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN`;
const WALLPAPER_STORAGE_KEY = 'countdown-wallpaper';

function getExamTime(year, day, hour = 0) {
    return Date.UTC(year, 5, day, hour) - BEIJING_OFFSET;
}

function getBingImageUrl(path) {
    if (typeof path !== 'string') {
        return null;
    }

    try {
        const url = new URL(path, BING_ORIGIN);
        return url.origin === BING_ORIGIN && url.pathname === '/th' && url.searchParams.has('id')
            ? url.href
            : null;
    } catch {
        return null;
    }
}

function startDailyWallpaper(hero) {
    const dayLength = SECONDS_PER_DAY * 1000;
    const getBeijingDay = (now) => Math.floor((now + BEIJING_OFFSET) / dayLength);
    let saved;

    try {
        saved = JSON.parse(localStorage.getItem(WALLPAPER_STORAGE_KEY));
    } catch {
        // The page also works when the browser blocks local storage.
    }

    async function updateWallpaper() {
        const now = Date.now();
        const day = getBeijingDay(now);
        setTimeout(updateWallpaper, (day + 1) * dayLength - BEIJING_OFFSET - now);

        const previousUrl = getBingImageUrl(saved?.url);
        let url = saved?.day === day ? previousUrl : null;

        try {
            if (!url) {
                // Bing's archive response is not readable cross-origin without a relay.
                const response = await fetch(`https://proxy.cors.dev/${BING_ARCHIVE_URL}`, {
                    referrerPolicy: 'no-referrer',
                    signal: AbortSignal.timeout?.(8000),
                });
                if (!response.ok) {
                    throw new Error('Bing wallpaper archive unavailable');
                }

                const { images } = await response.json();
                const candidates = [...new Set(images.map((image) => getBingImageUrl(image?.url)).filter(Boolean))];
                const alternatives = candidates.filter((candidate) => candidate !== previousUrl);
                const pool = alternatives.length ? alternatives : candidates;
                if (!pool.length) {
                    throw new Error('No Bing wallpapers returned');
                }

                url = pool[Math.floor(Math.random() * pool.length)];
            }

            const image = new Image();
            image.src = url;
            await image.decode();

            if (day !== getBeijingDay(Date.now())) {
                return;
            }

            hero.style.setProperty('--hero-image', `url(${JSON.stringify(url)})`);
            saved = { day, url };
        } catch {
            if (day === getBeijingDay(Date.now())) {
                hero.style.removeProperty('--hero-image');
            }
            return;
        }

        try {
            localStorage.setItem(WALLPAPER_STORAGE_KEY, JSON.stringify(saved));
        } catch {
            // The current tab can keep the wallpaper even without persistent storage.
        }
    }

    updateWallpaper();
}

document.addEventListener('DOMContentLoaded', () => {
    const brandAvatar = document.getElementById('brand-avatar');
    const showBrandFallback = () => { brandAvatar.hidden = true; };
    brandAvatar.addEventListener('error', showBrandFallback, { once: true });
    brandAvatar.addEventListener('load', () => { brandAvatar.hidden = false; }, { once: true });
    if (brandAvatar.complete) {
        brandAvatar.hidden = brandAvatar.naturalWidth === 0;
    }

    const countdown = document.getElementById('countdown');
    const prefix = document.getElementById('countdown-prefix');
    const greeting = document.getElementById('greeting');
    const year = document.getElementById('year');
    const examDate = document.getElementById('exam-date');
    const examWeekday = document.getElementById('exam-weekday');
    const days = document.getElementById('days');
    const hours = document.getElementById('hours');
    const minutes = document.getElementById('minutes');
    const seconds = document.getElementById('seconds');
    const weekdayFormat = new Intl.DateTimeFormat('zh-CN', {
        weekday: 'long',
        timeZone: 'Asia/Shanghai',
    });

    function updateCountdown() {
        const now = Date.now();
        const currentYear = new Date(now + BEIJING_OFFSET).getUTCFullYear();
        const start = getExamTime(currentYear, 7);
        const end = getExamTime(currentYear, 9, 18);
        const examInProgress = now >= start && now <= end;
        const targetYear = now > end ? currentYear + 1 : currentYear;
        const target = getExamTime(targetYear, 7);

        if (year.textContent !== String(targetYear)) {
            year.textContent = String(targetYear);
            examDate.dateTime = `${targetYear}-06-07`;
            examDate.textContent = `${targetYear} 年 6 月 7 日`;
            examWeekday.textContent = weekdayFormat.format(target);
        }

        countdown.hidden = examInProgress;
        prefix.hidden = examInProgress;
        greeting.hidden = !examInProgress;

        if (examInProgress) {
            return;
        }

        const remaining = Math.floor((target - now) / 1000);
        days.textContent = String(Math.floor(remaining / SECONDS_PER_DAY));
        hours.textContent = String(Math.floor(remaining % SECONDS_PER_DAY / SECONDS_PER_HOUR)).padStart(2, '0');
        minutes.textContent = String(Math.floor(remaining % SECONDS_PER_HOUR / 60)).padStart(2, '0');
        seconds.textContent = String(remaining % 60).padStart(2, '0');
    }

    const quote = document.getElementById('hitokoto');
    const quoteSource = document.getElementById('quote-source');
    const quoteButton = document.getElementById('quote-refresh');
    const localSource = quoteSource.textContent;
    const localQuotes = [
        quote.textContent,
        '按自己的节奏，把今天的计划做完。',
        '把一道错题想明白，也是一份收获。',
        '累了就休息一会儿，再接着往下读。',
    ];
    let localQuoteIndex = 0;
    let quoteLoading = false;

    async function refreshQuote(manual = false) {
        if (quoteLoading) {
            return;
        }

        quoteLoading = true;
        quoteButton.setAttribute('aria-disabled', 'true');

        try {
            const response = await fetch(QUOTE_URL, {
                signal: AbortSignal.timeout?.(5000),
            });
            if (!response.ok) {
                throw new Error('Quote request failed');
            }

            const data = await response.json();
            const text = typeof data?.hitokoto === 'string' ? data.hitokoto.trim() : '';
            if (!text || (manual && text === quote.textContent)) {
                throw new Error('No new quote returned');
            }

            const source = typeof data.from === 'string' ? data.from.trim() : '';
            quote.textContent = text;
            quoteSource.textContent = source || '一言';
        } catch {
            if (manual) {
                localQuoteIndex = (localQuoteIndex + 1) % localQuotes.length;
                quote.textContent = localQuotes[localQuoteIndex];
                quoteSource.textContent = localSource;
            }
        } finally {
            quoteLoading = false;
            quoteButton.removeAttribute('aria-disabled');
        }
    }

    const fullscreenButton = document.getElementById('fullscreen-toggle');
    const hero = document.querySelector('.hero');
    const fullscreenLabel = document.getElementById('fullscreen-label');
    const fullscreenEnter = document.getElementById('fullscreen-enter');
    const fullscreenExit = document.getElementById('fullscreen-exit');

    async function lockLandscapeForFullscreen() {
        if (!screen.orientation?.lock) {
            return;
        }

        try {
            await screen.orientation.lock('landscape');
        } catch {
            // A portrait fullscreen viewport uses the CSS landscape scene fallback.
        }
    }

    function unlockScreenOrientation() {
        try {
            screen.orientation?.unlock?.();
        } catch {
            // Orientation unlock is optional and may be blocked by the browser.
        }
    }

    function updateFullscreenButton() {
        const isFullscreen = document.fullscreenElement === hero;
        fullscreenLabel.textContent = isFullscreen ? '退出全屏' : '全屏';
        fullscreenButton.setAttribute('aria-label', isFullscreen ? '退出倒计时卡片全屏' : '倒计时卡片全屏');
        fullscreenEnter.hidden = isFullscreen;
        fullscreenExit.hidden = !isFullscreen;
    }

    if (document.fullscreenEnabled) {
        fullscreenButton.hidden = false;
        updateFullscreenButton();
        document.addEventListener('fullscreenchange', () => {
            updateFullscreenButton();
            if (!document.fullscreenElement) {
                unlockScreenOrientation();
            }
        });
        document.addEventListener('keydown', async (event) => {
            if (event.key === 'Escape' && document.fullscreenElement === hero) {
                try {
                    await document.exitFullscreen();
                } catch {
                    updateFullscreenButton();
                }
            }
        });
        fullscreenButton.addEventListener('click', async () => {
            try {
                if (document.fullscreenElement) {
                    await document.exitFullscreen();
                } else {
                    await hero.requestFullscreen();
                    await lockLandscapeForFullscreen();
                }
            } catch {
                updateFullscreenButton();
            }
        });
    }

    updateCountdown();
    setInterval(updateCountdown, 1000);
    startDailyWallpaper(hero);

    quoteButton.hidden = false;
    quoteButton.addEventListener('click', () => refreshQuote(true));
    refreshQuote();
    setInterval(refreshQuote, 60 * 60 * 1000);
});
