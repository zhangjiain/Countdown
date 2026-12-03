function startWallpaper(hero) {
    const API = 'https://mini.browser.360.cn/newtab/imgsx?tid=1&page=1&uid=0';
    const STORAGE_KEY = 'countdown-wallpaper-360';
    const CACHE_NAME = 'countdown-wallpaper-images-v1';
    const MINUTE = 60000;
    const RETRY = 15000;
    const themedAsset = 'assets/wallpapers/gaokao-study-fallback.png';
    const themedId = new URL(themedAsset, document.baseURI || 'https://countdown.invalid/').href;
    const fallbacks = new Map([
        [themedId, themedAsset],
        ['https://browser6.qhimg.com/bdr/__85/t011dc08075b491a3f9.jpg', 'assets/wallpapers/360-1.jpg'],
        ['https://browser6.qhimg.com/t017790a05d64295077.jpg', 'assets/wallpapers/360-2.jpg'],
        ['https://browser6.qhimg.com/bdr/__85/t01dded7f8123abf8d7.jpg', 'assets/wallpapers/360-3.jpg'],
    ]);
    const normalize = (value) => {
        try {
            if (typeof value !== 'string' || !value.trim()) return null;
            if (value === themedId) return themedId;
            const url = new URL(value);
            if (!['http:', 'https:'].includes(url.protocol)) return null;
            url.protocol = 'https:';
            return url.href;
        } catch { return null; }
    };
    const unique = (items) => [...new Set(items.map(normalize).filter(Boolean))];
    let saved;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { /* Storage is optional. */ }
    const previous = normalize(saved?.url);
    const history = new Set(unique(Array.isArray(saved?.history) ? saved.history : []));
    if (previous) history.add(previous);
    let gallery = unique(Array.isArray(saved?.gallery) ? saved.gallery : []);
    const prepared = new Map();
    const preparing = new Map();
    const failedUntil = new Map();
    const attemptedAt = new Map();
    const controllers = new Set();
    const cancellations = new Set();
    const listeners = [];
    let current = null;
    let stopped = false;
    let deadline = Date.now() + MINUTE;
    let refreshAt = 0;
    let apiFailedUntil = 0;
    let warmAt = 0;
    let refreshPromise = null;
    let liveGallery = new Set();
    let promoted = false;
    let startupSeen = false;
    let cacheWrites = Promise.resolve();
    const cachePromise = (() => {
        try { return globalThis.caches ? bounded(caches.open(CACHE_NAME), 1000).catch(() => null) : Promise.resolve(null); }
        catch { return Promise.resolve(null); }
    })();

    async function bounded(promise, milliseconds) {
        if (stopped) throw new Error('Wallpaper stopped');
        let timeout;
        let cancel;
        try {
            return await Promise.race([promise, new Promise((_, reject) => {
                cancel = () => reject(new Error('Wallpaper stopped'));
                cancellations.add(cancel);
                timeout = setTimeout(() => reject(new Error('Wallpaper operation timed out')), milliseconds);
            })]);
        } finally { clearTimeout(timeout); cancellations.delete(cancel); }
    }

    function persist() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                url: current || previous, history: [...history], gallery,
            }));
        } catch { /* Keep rotating with the in-memory history. */ }
    }

    async function fetchTimed(url, options = {}, consume = (response) => response) {
        const controller = new AbortController();
        controllers.add(controller);
        try {
            return await bounded(
                fetch(url, { ...options, signal: controller.signal, referrerPolicy: 'no-referrer' }).then(consume),
                8000,
            );
        } catch (error) {
            controller.abort();
            throw error;
        } finally {
            controllers.delete(controller);
        }
    }

    async function decode(src) {
        if (stopped) throw new Error('Wallpaper stopped');
        const image = new Image();
        image.referrerPolicy = 'no-referrer';
        try {
            const loaded = new Promise((resolve, reject) => {
                image.onload = resolve;
                image.onerror = () => reject(new Error('Wallpaper image unavailable'));
            });
            image.src = src;
            // Observe load errors even when decode() supplies the completion promise.
            loaded.catch(() => {});
            await bounded(image.decode ? image.decode() : loaded, 10000);
            if (!image.naturalWidth) throw new Error('Empty wallpaper image');
        } finally {
            image.onload = image.onerror = null;
        }
    }

    function release(resource) {
        if (resource?.objectURL) URL.revokeObjectURL(resource.objectURL);
    }

    function trimPrepared() {
        for (const [id, resource] of prepared) {
            if (prepared.size <= fallbacks.size + 3) break;
            if (id === current || fallbacks.has(id)) continue;
            prepared.delete(id);
            release(resource);
        }
    }

    function storeImage(id, response) {
        cacheWrites = cacheWrites.then(async () => {
            const cache = await cachePromise;
            if (!cache || stopped) return;
            await bounded(cache.put(id, response), 8000);
            const keys = await bounded(cache.keys(), 1000);
            let excess = keys.length - 12;
            for (const key of keys) {
                if (excess <= 0 || stopped) break;
                if (key.url === current || fallbacks.has(key.url)) continue;
                await bounded(cache.delete(key), 1000);
                excess--;
            }
        }).catch(() => {});
    }

    async function readResponse(response, milliseconds = 8000) {
        const copy = response.clone();
        return { blob: await bounded(response.blob(), milliseconds), response: copy };
    }

    async function responseResource(data) {
        const objectURL = URL.createObjectURL(data.blob);
        try {
            await decode(objectURL);
            return { src: objectURL, objectURL, response: data.response };
        } catch (error) {
            URL.revokeObjectURL(objectURL);
            throw error;
        }
    }

    function prepare(id) {
        if (stopped || prepared.has(id)) return Promise.resolve(prepared.get(id));
        if (preparing.has(id)) return preparing.get(id);
        if (Date.now() < (failedUntil.get(id) || 0)) return Promise.resolve(null);
        attemptedAt.set(id, Date.now());
        const promise = (async () => {
            let resource;
            const cache = await cachePromise;
            try {
                const cached = cache && await bounded(cache.match(id), 1000).catch(() => null);
                if (cached) {
                    try { resource = await responseResource(await readResponse(cached, 1000)); }
                    catch { bounded(cache.delete(id), 1000).catch(() => {}); }
                }
                if (!resource) {
                    try {
                        if (stopped) return null;
                        const data = await fetchTimed(fallbacks.get(id) || id, {}, (response) => {
                            if (!response.ok) throw new Error('Wallpaper request failed');
                            return readResponse(response);
                        });
                        resource = await responseResource(data);
                        if (!stopped) storeImage(id, resource.response);
                    } catch (error) {
                        const local = fallbacks.get(id);
                        if (stopped || !local) throw error;
                        await decode(local);
                        resource = { src: local };
                    }
                }
                if (stopped) { release(resource); return null; }
                delete resource.response;
                prepared.set(id, resource);
                failedUntil.delete(id);
                trimPrepared();
                if (!current) rotate();
                else promoteReady();
                return resource;
            } catch {
                release(resource);
                failedUntil.set(id, Date.now() + RETRY);
                return null;
            } finally {
                preparing.delete(id);
                if (!stopped && !current) rotate();
            }
        })();
        preparing.set(id, promise);
        return promise;
    }

    function warm() {
        if (stopped || Date.now() < warmAt) return;
        const candidates = gallery.filter((id) => id !== current && (promoted || id !== previous)
            && Date.now() >= (failedUntil.get(id) || 0));
        const unseen = candidates.filter((id) => !history.has(id));
        const order = unseen.length ? unseen : candidates;
        const ready = order.filter((id) => prepared.has(id) || preparing.has(id));
        const needed = Math.max(0, 2 - ready.length);
        const next = order.filter((id) => !prepared.has(id) && !preparing.has(id))
            .sort((a, b) => (attemptedAt.get(a) || 0) - (attemptedAt.get(b) || 0)).slice(0, needed);
        if (!next.length) return;
        // Failed batches move on gradually rather than downloading the entire gallery at once.
        warmAt = Date.now() + RETRY;
        next.forEach(prepare);
    }

    function apply(id) {
        const resource = prepared.get(id);
        if (stopped || !resource || id === (current || previous)) return false;
        const first = !current;
        if (first) startupSeen = history.has(id);
        current = id;
        hero.style.setProperty('--hero-image', `url(${JSON.stringify(resource.src)})`);
        history.add(id);
        if (liveGallery.has(id) && (!first || !startupSeen)) promoted = true;
        deadline = Date.now() + MINUTE;
        persist();
        trimPrepared();
        warm();
        return true;
    }

    function promoteReady() {
        if (stopped || promoted || !current || (liveGallery.has(current) && !startupSeen)) return;
        const unseen = [...prepared.keys()].filter((id) => id !== previous
            && liveGallery.has(id) && !history.has(id));
        if (unseen.length) apply(unseen[Math.floor(Math.random() * unseen.length)]);
    }

    function rotate() {
        if (stopped) return false;
        if ((gallery.length ? gallery : [...fallbacks.keys()]).every((id) => history.has(id))) {
            history.clear();
            if (current || previous) history.add(current || previous);
        }
        if (!current && themedId !== previous && !history.has(themedId)) {
            if (prepared.has(themedId)) return apply(themedId);
            if (preparing.has(themedId)) return false;
        }
        const choices = [...prepared.keys()].filter((id) => id !== (current || previous));
        const unseen = choices.filter((id) => !history.has(id));
        if (!current && !unseen.length && [...preparing.keys()]
            .some((id) => fallbacks.has(id) && id !== previous && !history.has(id))) return false;
        const pool = unseen.length ? unseen : choices;
        const changed = pool.length ? apply(pool[Math.floor(Math.random() * pool.length)]) : false;
        warm();
        return changed;
    }

    function refresh(force = false) {
        if (stopped) return Promise.resolve();
        if (refreshPromise) return refreshPromise;
        const now = Date.now();
        if (now < apiFailedUntil || (!force && now < refreshAt)) return Promise.resolve();
        refreshPromise = (async () => {
            try {
                const payload = await fetchTimed(API, { cache: 'no-store' }, (response) => {
                    if (!response.ok) throw new Error('Wallpaper API unavailable');
                    return response.json();
                });
                if (payload?.code !== 200 || !Array.isArray(payload.data?.list)) throw new Error('Invalid gallery');
                const urls = unique(payload.data.list.map((item) => item?.img));
                if (!urls.length) throw new Error('Empty gallery');
                if (stopped) return;
                gallery = urls;
                liveGallery = new Set(urls);
                if (liveGallery.has(current) && !startupSeen) promoted = true;
                apiFailedUntil = 0;
                refreshAt = Date.now() + 10 * MINUTE;
                warmAt = 0;
                persist();
                promoteReady();
                warm();
            } catch {
                apiFailedUntil = Date.now() + RETRY;
                refreshAt = apiFailedUntil;
            } finally { refreshPromise = null; }
        })();
        return refreshPromise;
    }

    function tickDue() {
        if (stopped) return;
        if (Date.now() >= deadline) {
            deadline = Date.now() + MINUTE;
            rotate();
        }
    }

    function tick() {
        if (stopped) return;
        if (!current) rotate();
        tickDue();
        refresh();
        warm();
    }

    function listen(target, event, callback) {
        target.addEventListener(event, callback);
        listeners.push(() => target.removeEventListener(event, callback));
    }

    function resume() {
        tick();
        refresh(true);
    }

    function stop() {
        if (stopped) return;
        stopped = true;
        clearInterval(ticker);
        listeners.forEach((remove) => remove());
        cancellations.forEach((cancel) => cancel());
        controllers.forEach((controller) => controller.abort());
        prepared.forEach(release);
        prepared.clear();
    }

    const ticker = setInterval(tick, 1000);
    listen(document, 'visibilitychange', () => { if (!document.hidden) resume(); });
    listen(document, 'resume', resume);
    listen(document, 'fullscreenchange', tickDue);
    listen(globalThis, 'pageshow', resume);
    listen(globalThis, 'online', resume);
    listen(globalThis, 'pagehide', (event) => { if (!event.persisted) stop(); });
    fallbacks.forEach((_, id) => prepare(id));
    warm();
    refresh();
    return { rotate, refresh, stop };
}
