const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const API = 'https://mini.browser.360.cn/newtab/imgsx?tid=1&page=1&uid=0';
const KEY = 'countdown-wallpaper-360';
const CACHE_NAME = 'countdown-wallpaper-images-v1';
const ORIGIN = 'https://countdown.example.test/';
const THEME_PATH = 'assets/wallpapers/gaokao-study-fallback.png';
const THEME = ORIGIN + THEME_PATH;
const MINUTE = 60000;
const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'wallpaper.js'), 'utf8');
const REMOTE_FALLBACKS = new Map([
    [ORIGIN + 'assets/wallpapers/360-1.jpg', 'https://browser6.qhimg.com/bdr/__85/t011dc08075b491a3f9.jpg'],
    [ORIGIN + 'assets/wallpapers/360-2.jpg', 'https://browser6.qhimg.com/t017790a05d64295077.jpg'],
    [ORIGIN + 'assets/wallpapers/360-3.jpg', 'https://browser6.qhimg.com/bdr/__85/t01dded7f8123abf8d7.jpg'],
]);
const FALLBACKS = new Map([[THEME, THEME], ...REMOTE_FALLBACKS]);
const URLS = ['first', 'second', 'third'].map(name => 'https://browser6.qhimg.com/' + name + '.jpg');
const payloadFor = urls => ({ code: 200, data: { list: urls.map(img => ({ img })) } });
const freshState = () => ({ storage: new Map(), caches: new Map() });

function eventTarget() {
    const listeners = new Map();
    return {
        addEventListener(type, listener) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(listener);
        },
        removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
        dispatch(type, event = {}) {
            for (const listener of [...(listeners.get(type) || [])]) listener({ type, ...event });
        },
        listenerCount() { return [...listeners.values()].reduce((sum, entries) => sum + entries.size, 0); },
    };
}

async function scenario(options = {}) {
    const state = options.state || freshState();
    const baseURI = options.baseURI || ORIGIN;
    const themeId = new URL(THEME_PATH, baseURI).href;
    const fallbacks = new Map([[themeId, themeId], ...[...REMOTE_FALLBACKS].map(([local, id]) => [
        new URL(local.slice(ORIGIN.length), baseURI).href, id,
    ])]);
    const canonical = value => fallbacks.get(value) || value;
    let now = Date.parse('2026-12-03T04:00:00Z');
    let nextTimer = 0;
    let nextObjectURL = 0;
    let apiMode = options.apiMode || 'ok';
    const broken = new Set(options.broken || []);
    const hanging = new Set(options.hanging || []);
    const deferred = new Set(options.deferred || []);
    const pendingImages = new Map();
    const pendingAPI = [];
    const timers = new Map();
    const requests = [];
    const decoded = [];
    const paints = [];
    const properties = new Map();
    const objectURLs = new Map();
    const revoked = new Set();
    const windowEvents = eventTarget();
    const document = Object.assign(eventTarget(), { hidden: false, baseURI });
    const absolute = value => new URL(typeof value === 'string' ? value : value.url, baseURI).href;
    const logicalSource = value => objectURLs.get(value)?.sourceUrl || absolute(value);
    const imageFails = value => broken.has(canonical(logicalSource(value)));
    const imageHangs = value => hanging.has(canonical(logicalSource(value)));
    const schedule = (callback, delay = 0, interval = false) => {
        const id = ++nextTimer;
        timers.set(id, { callback, at: now + Math.max(0, Number(delay)), interval: interval ? Number(delay) : 0 });
        return id;
    };
    const settle = async () => {
        // Blob preparation and serialized CacheStorage writes span several microtask turns.
        for (let turn = 0; turn < 12; turn += 1) await new Promise(setImmediate);
    };
    class Clock extends Date { static now() { return now; } }
    class TestURL extends URL {
        static createObjectURL(blob) {
            const url = 'blob:' + ORIGIN + (++nextObjectURL);
            objectURLs.set(url, blob);
            return url;
        }
        static revokeObjectURL(url) { revoked.add(url); }
    }
    class TestResponse {
        constructor(body, init = {}) {
            this.body = body;
            this.status = init.status || 200;
            this.ok = this.status >= 200 && this.status < 300;
            this.headers = new Headers(init.headers || { 'Content-Type': 'image/jpeg' });
        }
        clone() { return new TestResponse(this.body, { status: this.status, headers: this.headers }); }
        async blob() { return this.body instanceof Blob ? this.body : new Blob([this.body]); }
        async json() { return typeof this.body === 'string' ? JSON.parse(this.body) : this.body; }
    }
    const imageResponse = url => {
        const type = url.endsWith('.png') ? 'image/png' : 'image/jpeg';
        const blob = new Blob(['original image bytes: ' + url], { type });
        blob.sourceUrl = url;
        return new TestResponse(blob, { headers: { 'Content-Type': type } });
    };
    if (options.cachedImages) {
        state.caches.set(CACHE_NAME, new Map(options.cachedImages.map(url => [url, imageResponse(url)])));
    }
    class TestImage {
        constructor() { this.naturalWidth = 0; this.naturalHeight = 0; }
        set src(value) {
            this.url = value;
            decoded.push(logicalSource(value));
            if (imageHangs(value)) return;
            const id = canonical(logicalSource(value));
            if (deferred.has(id)) {
                if (!pendingImages.has(id)) pendingImages.set(id, []);
                pendingImages.get(id).push(this);
                return;
            }
            queueMicrotask(() => {
                if (imageFails(value)) this.onerror?.(new Error('Invalid image'));
                else { this.naturalWidth = 1920; this.naturalHeight = 1080; this.onload?.(); }
            });
        }
        get src() { return this.url; }
        async decode() {
            if (imageHangs(this.url)) return new Promise(() => {});
            if (deferred.has(canonical(logicalSource(this.url)))) return new Promise((resolve, reject) => {
                this.finishDecode = resolve;
                this.failDecode = reject;
            });
            if (imageFails(this.url)) throw new Error('Invalid image');
            this.naturalWidth = 1920;
            this.naturalHeight = 1080;
        }
    }
    const cacheStorage = {
        async open(name) {
            if (options.cacheBlocked) throw new Error('CacheStorage denied');
            if (!state.caches.has(name)) state.caches.set(name, new Map());
            const entries = state.caches.get(name);
            return {
                async match(key) { return entries.get(absolute(key))?.clone(); },
                async put(key, response) { entries.set(absolute(key), response.clone()); },
                async delete(key) { return entries.delete(absolute(key)); },
                async keys() { return [...entries.keys()].map(url => ({ url })); },
            };
        },
    };
    const hero = { style: {
        setProperty(name, value) {
            properties.set(name, value);
            if (name !== '--hero-image') return;
            const match = /^url\((.*)\)$/.exec(value);
            assert.ok(match, 'wallpaper is written as a CSS image URL');
            const src = match[1].startsWith('"') ? JSON.parse(match[1]) : match[1].replace(/^['"]|['"]$/g, '');
            assert.ok(!revoked.has(src), 'never paint an already revoked Blob URL');
            paints.push({ at: now, src, source: logicalSource(src), id: canonical(logicalSource(src)) });
        },
        removeProperty(name) { properties.delete(name); },
    } };
    const context = vm.createContext({
        Date: Clock, URL: TestURL, JSON, Set, Map, Array, Math: Object.assign(Object.create(Math), { random: () => 0 }),
        Blob, Response: TestResponse, Headers, AbortController, AbortSignal,
        document, location: new URL(baseURI),
        addEventListener: windowEvents.addEventListener,
        removeEventListener: windowEvents.removeEventListener,
        localStorage: {
            getItem(key) { if (options.storageBlocked) throw new Error('Storage denied'); return state.storage.get(key) || null; },
            setItem(key, value) { if (options.storageBlocked) throw new Error('Storage denied'); state.storage.set(key, value); },
        },
        caches: options.noCache ? undefined : cacheStorage,
        fetch: async (input, init = {}) => {
            const url = absolute(input);
            requests.push({ url, at: now, signal: init.signal });
            if (init.signal?.aborted) throw new Error('Aborted');
            if (url === API) {
                if (apiMode === 'error') throw new Error('Offline');
                if (apiMode === 'http-error') return new TestResponse('', { status: 503 });
                if (apiMode === 'hang') return new Promise((resolve, reject) => {
                    init.signal?.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
                });
                if (apiMode === 'json-hang') {
                    const response = new TestResponse('');
                    response.json = () => new Promise(() => {});
                    return response;
                }
                if (apiMode === 'deferred') return new Promise((resolve, reject) => {
                    pendingAPI.push(resolve);
                    init.signal?.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
                });
                return new TestResponse(options.payload || payloadFor(URLS));
            }
            if (options.remoteImagesFail && !fallbacks.has(url)) throw new Error('Image network unavailable');
            return imageResponse(url);
        },
        Image: TestImage,
        setTimeout: (callback, delay) => schedule(callback, delay),
        clearTimeout: id => timers.delete(id),
        setInterval: (callback, delay) => schedule(callback, delay, true),
        clearInterval: id => timers.delete(id),
    });
    context.window = context;
    vm.runInContext(SOURCE, context, { filename: 'wallpaper.js' });
    const controller = context.startWallpaper(hero);
    assert.deepEqual(Object.keys(controller).sort(), ['refresh', 'rotate', 'stop']);
    for (const method of Object.values(controller)) assert.equal(typeof method, 'function');
    await settle();
    return {
        state, controller, requests, decoded, paints, properties, timers, revoked, objectURLs, fallbacks, themeId,
        document, windowEvents, settle, broken,
        current: () => paints.at(-1)?.id,
        async releaseAPI(payload = options.payload || payloadFor(URLS)) {
            assert.ok(pendingAPI.length, 'the delayed API request is pending before release');
            apiMode = 'ok';
            for (const resolve of pendingAPI.splice(0)) resolve(new TestResponse(payload));
            await settle();
        },
        async releaseDecode(id, { fail = false } = {}) {
            deferred.delete(id);
            if (fail) broken.add(id);
            for (const image of pendingImages.get(id) || []) {
                if (fail) {
                    image.onerror?.(new Error('Invalid image'));
                    image.failDecode?.(new Error('Invalid image'));
                } else {
                    image.naturalWidth = 1920;
                    image.naturalHeight = 1080;
                    image.onload?.();
                    image.finishDecode?.();
                }
            }
            pendingImages.delete(id);
            await settle();
        },
        setApiMode(mode) { apiMode = mode; },
        jump(ms) { now += ms; },
        async advance(ms) {
            const until = now + ms;
            let callbacks = 0;
            while (true) {
                const due = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                assert.ok(++callbacks < 10000, 'wallpaper work must remain bounded');
                const [id, timer] = due;
                now = Math.max(now, timer.at);
                if (timer.interval) timer.at = now + timer.interval;
                else timers.delete(id);
                timer.callback();
                await settle();
            }
            now = until;
            await settle();
        },
        stop() { controller.stop(); },
    };
}

function assertFallback(result, message) { assert.ok([...result.fallbacks.values()].includes(result.current()), message); }
function requestCount(result, url) { return result.requests.filter(request => request.url === url).length; }

async function main() {
    const direct = await scenario({ payload: { code: 200, data: { list: [
        { img: URLS[0].replace('https:', 'http:') }, { img: URLS[0] },
        { img: URLS[1] }, { img: URLS[2] },
        { img: 'javascript:alert(1)' }, { img: null }, { url: 'https://browser6.qhimg.com/wrong-field.jpg' },
    ] } } });
    assert.equal(requestCount(direct, API), 1, 'read JSON directly from the requested 360 endpoint');
    assert.equal(direct.current(), URLS[0], 'show the normalized img field after live preparation');
    assert.ok(direct.requests.every(({ url }) => url.startsWith('https:')), 'all network requests use HTTPS');
    assert.equal(requestCount(direct, URLS[0]), 1, 'deduplicate http/https copies of an API image');
    assert.equal(requestCount(direct, 'https://browser6.qhimg.com/wrong-field.jpg'), 0, 'ignore fields other than img');
    assert.equal(JSON.parse(direct.state.storage.get(KEY)).url, URLS[0], 'persist the canonical source URL, not its temporary Blob URL');
    assert.ok([...direct.state.caches.values()].some(entries => entries.has(URLS[0])), 'store prepared image bytes in CacheStorage');
    direct.stop();

    let state = freshState();
    const displayed = [];
    for (let load = 0; load < 4; load += 1) {
        const result = await scenario({ state });
        assert.equal(requestCount(result, API), 1, 'request a fresh gallery on every page load');
        assert.ok(URLS.includes(result.current()), 'online startup settles on a live API image');
        if (displayed.length) assert.notEqual(result.current(), displayed.at(-1), 'every reload avoids the last displayed image');
        displayed.push(result.current());
        result.stop();
    }
    assert.equal(new Set(displayed.slice(0, 3)).size, 3, 'use each API image before beginning another cycle');

    // The real API's first three IDs are also the bundled fallback IDs. Unlike a
    // disjoint synthetic gallery, they cannot hide startup ordering behind live promotion.
    const realURLs = [...REMOTE_FALLBACKS.values()];
    const overlapState = freshState();
    for (let load = 0; load < 2; load += 1) {
        const result = await scenario({ state: overlapState, payload: payloadFor(realURLs), broken: [THEME] });
        assert.equal(result.current(), realURLs[load], 'the real overlapping pool advances on consecutive reloads');
        result.stop();
    }
    const thirdReloadState = {
        storage: new Map(overlapState.storage),
        caches: new Map([...overlapState.caches].map(([name, entries]) => [name, new Map(entries)])),
    };
    const staggered = await scenario({ state: thirdReloadState, payload: payloadFor(realURLs), deferred: [realURLs[2]], broken: [THEME] });
    assert.equal(staggered.paints.length, 0, 'do not show a fast seen fallback while the only unseen image is still decoding');
    await staggered.releaseDecode(realURLs[2]);
    assert.equal(staggered.paints[0]?.id, realURLs[2], 'the third reload first displays the slow unseen image');
    assert.equal(staggered.current(), realURLs[2], 'the unseen image remains selected after all preparation settles');
    staggered.stop();
    const unseenFails = await scenario({ state: overlapState, payload: payloadFor(realURLs), deferred: [realURLs[2]], broken: [THEME] });
    assert.equal(unseenFails.paints.length, 0, 'a pending unseen image still gets priority when it may fail');
    await unseenFails.releaseDecode(realURLs[2], { fail: true });
    assert.equal(unseenFails.paints[0]?.id, realURLs[0], 'failure of the only unseen image promptly displays a usable alternative');
    assert.notEqual(unseenFails.current(), realURLs[1], 'failure recovery still avoids the previous reload image');
    unseenFails.stop();

    const mixedURLs = [...realURLs, ...URLS];
    const mixedState = freshState();
    const mixedDisplayed = new Set();
    for (let load = 0; load < mixedURLs.length; load += 1) {
        const result = await scenario({ state: mixedState, payload: payloadFor(mixedURLs) });
        assert.ok(mixedURLs.includes(result.current()), 'an overlapping gallery settles on a live source');
        assert.ok(!mixedDisplayed.has(result.current()), 'after bundled images are exhausted, reloads continue with unseen remote images');
        mixedDisplayed.add(result.current());
        result.stop();
    }
    assert.equal(mixedDisplayed.size, mixedURLs.length, 'use the entire overlapping live gallery before repeating');

    const delayedURLs = [...realURLs, ...URLS.slice(0, 2)];
    const delayedState = freshState();
    delayedState.storage.set(KEY, JSON.stringify({
        url: realURLs[2], history: realURLs, gallery: delayedURLs,
    }));
    const delayedAPI = await scenario({
        state: delayedState, apiMode: 'deferred', payload: payloadFor(delayedURLs), cachedImages: delayedURLs,
    });
    assertFallback(delayedAPI, 'a seen bundled image can cover the delayed gallery request');
    assert.ok(delayedAPI.decoded.includes(URLS[0]) && delayedAPI.decoded.includes(URLS[1]), 'both unseen cached remote images decode before the API response');
    assert.equal(requestCount(delayedAPI, URLS[0]) + requestCount(delayedAPI, URLS[1]), 0, 'the pre-response remote preparation uses CacheStorage bytes');
    assert.equal(requestCount(delayedAPI, API), 1, 'hold one gallery request while cached preparation completes');
    await delayedAPI.advance(4000);
    const beforeRelease = delayedAPI.paints.length;
    await delayedAPI.releaseAPI();
    assert.ok(URLS.slice(0, 2).includes(delayedAPI.current()), 'releasing the API immediately promotes an already prepared unseen live image');
    assert.equal(delayedAPI.paints.length, beforeRelease + 1, 'the delayed API response causes exactly one promotion');
    assert.equal(delayedAPI.paints.at(-1).at - delayedAPI.paints[0].at, 4000, 'live promotion does not wait for the 60-second rotation');
    await delayedAPI.advance(MINUTE - 1);
    assert.equal(delayedAPI.paints.length, beforeRelease + 1, 'prepared images and the API response do not cause an extra startup burst');
    await delayedAPI.advance(1);
    assert.equal(delayedAPI.paints.length, beforeRelease + 2, 'promotion starts a fresh full rotation interval');
    delayedAPI.stop();

    const largeURLs = Array.from({ length: 70 }, (_, index) => 'https://browser6.qhimg.com/' + index + '.jpg');
    state = freshState();
    const largeDisplayed = new Set();
    for (let load = 0; load < largeURLs.length; load += 1) {
        const result = await scenario({ state, payload: payloadFor(largeURLs) });
        assert.ok(largeURLs.includes(result.current()), 'large galleries still show an API candidate');
        assert.ok(!largeDisplayed.has(result.current()), 'do not repeat an API image before exhausting a 70-image gallery (reload ' + (load + 1) + ')');
        largeDisplayed.add(result.current());
        result.stop();
    }
    assert.equal(largeDisplayed.size, 70, 'retain history beyond the prepared and Blob-cache limits');

    const automatic = await scenario();
    const beforeMinute = automatic.paints.length;
    const first = automatic.current();
    await automatic.advance(MINUTE - 1);
    assert.equal(automatic.paints.length, beforeMinute, 'do not rotate before the 60-second interval');
    await automatic.advance(1);
    assert.equal(automatic.paints.length, beforeMinute + 1, 'rotate automatically after 60 seconds');
    assert.notEqual(automatic.current(), first, 'automatic rotation selects another prepared image');
    automatic.stop();

    const corruptState = freshState();
    corruptState.storage.set(KEY, '{invalid JSON');
    for (const options of [{ state: corruptState }, { storageBlocked: true, cacheBlocked: true }, { noCache: true }]) {
        const result = await scenario(options);
        assert.equal(result.current(), URLS[0], 'render with corrupt JSON or unavailable storage/cache');
        const ids = [result.current()];
        for (let rotation = 0; rotation < 2; rotation += 1) {
            result.controller.rotate();
            await result.settle();
            ids.push(result.current());
        }
        assert.equal(new Set(ids).size, 3, 'in-memory history remains useful when persistence is unavailable');
        result.stop();
    }

    for (const payload of [{ code: 500 }, { code: 200, data: { list: [] } },
        { code: 200, data: { list: {} } }, { code: 200, data: { list: [{ img: 'javascript:alert(1)' }, { img: null }] } }]) {
        const result = await scenario({ payload });
        assertFallback(result, 'invalid API payloads use a bundled wallpaper');
        assert.ok(result.requests.every(({ url }) => url === API || FALLBACKS.has(url)), 'invalid image entries never become image requests');
        result.stop();
    }

    for (const apiMode of ['error', 'http-error', 'hang', 'json-hang']) {
        const result = await scenario({ apiMode });
        assertFallback(result, 'API errors or a pending request cannot block prepared fallback display');
        assert.equal(result.current(), THEME, 'a fresh API outage starts with the Gaokao-themed background');
        const ids = [result.current()];
        for (let rotation = 1; rotation < FALLBACKS.size; rotation += 1) {
            await result.advance(MINUTE);
            ids.push(result.current());
        }
        assert.equal(new Set(ids).size, FALLBACKS.size, 'all four bundled images rotate while the API is unavailable');
        assert.ok(requestCount(result, API) <= 14, 'failed API requests back off instead of retrying every tick');
        result.stop();
    }

    const themedStart = await scenario({ apiMode: 'error', deferred: [THEME] });
    assert.equal(themedStart.paints.length, 0, 'fresh outage waits for the preferred theme while other fallback images finish first');
    await themedStart.releaseDecode(THEME);
    assert.equal(themedStart.paints[0]?.id, THEME, 'the first outage paint uses the Gaokao theme');
    const themePaints = themedStart.paints.length;
    await themedStart.advance(MINUTE - 1);
    assert.equal(themedStart.paints.length, themePaints, 'the themed fallback stays visible for the full interval');
    await themedStart.advance(1);
    assert.equal(themedStart.paints.length, themePaints + 1, 'themed outage display retains automatic 60-second rotation');
    assert.notEqual(themedStart.current(), THEME, 'outage rotation advances from the theme to another bundled image');
    themedStart.stop();

    for (const baseURI of ['http://127.0.0.1:4173/preview/', 'file:///C:/Countdown/index.html']) {
        const preview = await scenario({ baseURI, apiMode: 'error' });
        assert.equal(preview.current(), preview.themeId, 'the theme uses the preview page base URI');
        assert.equal(JSON.parse(preview.state.storage.get(KEY)).url, preview.themeId, 'preserve the exact local theme URL in saved history');
        assert.equal(requestCount(preview, preview.themeId), 1, 'load the themed fallback through the original HTTP/file preview URL');
        assert.ok(!preview.requests.some(({ url }) => url.startsWith('https://127.0.0.1')), 'do not upgrade a local HTTP preview asset to HTTPS');
        preview.stop();
        const reloaded = await scenario({ baseURI, apiMode: 'error', state: preview.state });
        assert.notEqual(reloaded.current(), preview.themeId, 'preview reload honors the saved themed URL and avoids repeating it');
        reloaded.stop();
    }

    const recovered = await scenario({ apiMode: 'error' });
    recovered.setApiMode('ok');
    await recovered.advance(15000);
    assert.ok(URLS.includes(recovered.current()), 'automatic retry recovers live images after a temporary API outage');
    recovered.stop();

    state = freshState();
    const primed = await scenario({ state });
    const prior = primed.current();
    primed.stop();
    const cached = await scenario({ state, apiMode: 'error', remoteImagesFail: true });
    assert.ok(cached.decoded.some(url => URLS.includes(url)), 'a later offline load prepares previously cached API image bytes');
    assert.ok(cached.decoded.includes(URLS[1]), 'reload decodes an image prepared by the previous visit');
    assert.equal(requestCount(cached, URLS[1]), 0, 'a cached image does not need another network request');
    for (let rotation = 0; rotation < FALLBACKS.size && !URLS.includes(cached.current()); rotation += 1) await cached.advance(MINUTE);
    assert.ok(URLS.includes(cached.current()), 'automatic offline rotation reaches the cached API images');
    assert.notEqual(cached.current(), prior, 'offline reload also avoids its previous image');
    cached.stop();

    const retry = await scenario({ broken: [URLS[0]] });
    assert.equal(retry.current(), URLS[1], 'decode failure tries another prepared API image');
    assert.equal(requestCount(retry, URLS[0]), 1, 'a failed image is not retried in a tight loop');
    retry.broken.delete(URLS[0]);
    await retry.advance(15000);
    assert.equal(requestCount(retry, URLS[0]), 2, 'failed image preparation can recover after its backoff');
    assert.ok(retry.objectURLs.size > retry.revoked.size, 'successful prepared Blob URLs remain usable');
    retry.stop();

    const allBroken = await scenario({ broken: URLS });
    assertFallback(allBroken, 'all remote decode failures leave a bundled image visible');
    await allBroken.advance(MINUTE);
    assertFallback(allBroken, 'fallback rotation survives repeated image failures');
    assert.ok(allBroken.requests.length < 40, 'bad-image recovery performs bounded batches of work');
    allBroken.stop();

    const hangingImage = await scenario({ hanging: [URLS[0]] });
    assert.equal(hangingImage.current(), URLS[1], 'one hanging decode does not block a prepared alternative');
    await hangingImage.advance(10000);
    assert.ok(hangingImage.revoked.size, 'a timed-out image releases its unusable Blob URL');
    hangingImage.stop();

    const events = await scenario();
    await events.advance(20000);
    const beforeEvents = events.paints.length;
    const resumeBurst = () => {
        events.document.dispatch('visibilitychange');
        events.document.dispatch('resume');
        events.document.dispatch('fullscreenchange');
        events.windowEvents.dispatch('pageshow');
        events.windowEvents.dispatch('online');
    };
    resumeBurst();
    await events.settle();
    assert.equal(events.paints.length, beforeEvents, 'visibility, online and fullscreen events do not rotate before the deadline');
    assert.equal(requestCount(events, API), 2, 'a burst of resume events shares one gallery refresh');
    for (let event = 0; event < 5; event += 1) events.document.dispatch('fullscreenchange');
    await events.settle();
    assert.equal(requestCount(events, API), 2, 'fullscreen changes do not start extra gallery refreshes');
    events.jump(5 * MINUTE);
    resumeBurst();
    await events.advance(0);
    assert.equal(events.paints.length, beforeEvents + 1, 'resume events and an overdue timer cause one rotation, without a catch-up burst');
    await events.advance(MINUTE - 1);
    assert.equal(events.paints.length, beforeEvents + 1, 'resuming starts one new full interval');
    await events.advance(1);
    assert.equal(events.paints.length, beforeEvents + 2);
    events.stop();
    assert.equal(events.timers.size, 0, 'stop removes timers after preparation finishes');
    assert.equal(events.document.listenerCount() + events.windowEvents.listenerCount(), 0, 'stop removes lifecycle listeners');
    assert.equal(events.revoked.size, events.objectURLs.size, 'stop revokes every created Blob URL');
    const stoppedPaints = events.paints.length;
    const stoppedRequests = events.requests.length;
    resumeBurst();
    events.controller.rotate();
    await events.controller.refresh();
    await events.advance(2 * MINUTE);
    assert.equal(events.paints.length, stoppedPaints, 'stop prevents further paints');
    assert.equal(events.requests.length, stoppedRequests, 'stop prevents further requests');

    const pending = await scenario({ apiMode: 'hang' });
    const pendingAPI = pending.requests.find(({ url }) => url === API);
    pending.stop();
    await pending.settle();
    assert.equal(pendingAPI.signal.aborted, true, 'stop aborts an in-flight API request');
    assert.equal(pending.timers.size, 0, 'aborted fetches release timeout timers');
    assert.equal(pending.revoked.size, pending.objectURLs.size, 'stopping with a pending API request releases image resources');

    const pendingDecode = await scenario({ hanging: [URLS[0]] });
    pendingDecode.stop();
    await pendingDecode.settle();
    assert.equal(pendingDecode.timers.size, 0, 'stop cancels an in-flight image decode timeout');
    assert.equal(pendingDecode.revoked.size, pendingDecode.objectURLs.size, 'stop releases Blob URLs belonging to in-flight image decodes');

    const pageLifecycle = await scenario();
    pageLifecycle.windowEvents.dispatch('pagehide', { persisted: true });
    assert.ok(pageLifecycle.timers.size, 'a page entering the back/forward cache remains resumable');
    pageLifecycle.windowEvents.dispatch('pagehide', { persisted: false });
    await pageLifecycle.settle();
    assert.equal(pageLifecycle.timers.size, 0, 'leaving the page stops the wallpaper timer');
    assert.equal(pageLifecycle.document.listenerCount() + pageLifecycle.windowEvents.listenerCount(), 0, 'leaving the page removes wallpaper listeners');
    assert.equal(pageLifecycle.revoked.size, pageLifecycle.objectURLs.size, 'leaving the page releases prepared images');

    console.log('PASS: 360 parsing/HTTPS, reload and 70-image history, 60s rotation, Blob cache, Gaokao fallback and previews, bounded retries, lifecycle events, and cleanup');
}

main().catch(error => { console.error('FAIL: ' + error.stack); process.exitCode = 1; });
