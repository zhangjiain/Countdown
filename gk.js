const BEIJING_OFFSET = 8 * 60 * 60 * 1000;
const SECONDS_PER_DAY = 24 * 60 * 60;
const SECONDS_PER_HOUR = 60 * 60;
const QUOTE_URL = 'https://v1.hitokoto.cn/?c=d&c=i&max_length=42';

function getExamTime(year, day, hour = 0) {
    return Date.UTC(year, 5, day, hour) - BEIJING_OFFSET;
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
    const clockHourHand = document.getElementById('clock-hour-hand');
    const clockMinuteHand = document.getElementById('clock-minute-hand');
    const clockSecondHand = document.getElementById('clock-second-hand');
    const clockDigital = document.getElementById('clock-digital');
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

    function updateClock() {
        const now = new Date(Date.now() + BEIJING_OFFSET);
        const hour = now.getUTCHours();
        const minute = now.getUTCMinutes();
        const second = now.getUTCSeconds();
        clockHourHand.setAttribute('transform', `rotate(${(hour % 12) * 30 + minute / 2 + second / 120} 60 60)`);
        clockMinuteHand.setAttribute('transform', `rotate(${minute * 6 + second / 10} 60 60)`);
        clockSecondHand.setAttribute('transform', `rotate(${second * 6} 60 60)`);
        const time = [hour, minute, second].map((value) => String(value).padStart(2, '0')).join(':');
        clockDigital.textContent = time;
        clockDigital.dateTime = `${now.toISOString().slice(0, 10)}T${time}+08:00`;
    }

    function updateDisplays() {
        updateCountdown();
        updateClock();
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
            updateDisplays();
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

    updateDisplays();
    setInterval(updateDisplays, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) updateDisplays(); });
    document.addEventListener('resume', updateDisplays);
    window.addEventListener('pageshow', updateDisplays);
    startWallpaper(hero);

    quoteButton.hidden = false;
    quoteButton.addEventListener('click', () => refreshQuote(true));
    refreshQuote();
    setInterval(refreshQuote, 60 * 60 * 1000);
});
