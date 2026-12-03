const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const listeners = new Map();
const elements = new Map();
const hero = makeElement('hero');
const intervals = [];
let now = Date.parse('2026-12-03T04:15:30Z');
class Clock extends Date { static now() { return now; } }

function makeElement(id) {
    return {
        id,
        hidden: false,
        textContent: id === 'quote-source' ? '一言' : '',
        attributes: new Map(),
        style: {
            setProperty() {},
            removeProperty() {},
        },
        setAttribute(name, value) { this.attributes.set(name, value); },
        removeAttribute() {},
        addEventListener(type, listener) {
            listeners.set(`${id}:${type}`, listener);
        },
    };
}

const document = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    documentElement: makeElement('document-element'),
    addEventListener(type, listener) {
        listeners.set(`document:${type}`, listener);
    },
    getElementById(id) {
        if (!elements.has(id)) {
            elements.set(id, makeElement(id));
        }
        return elements.get(id);
    },
    querySelector() {
        return hero;
    },
    async exitFullscreen() {
        this.fullscreenElement = null;
    },
};

document.documentElement.requestFullscreen = async () => {
    document.fullscreenElement = document.documentElement;
};
hero.requestFullscreen = async () => {
    document.fullscreenElement = hero;
};

const orientationCalls = [];
const screen = {
    // Some mobile browsers/webviews expose physical screen pixels here.
    width: Number(process.env.TEST_SCREEN_WIDTH || 1080),
    height: Number(process.env.TEST_SCREEN_HEIGHT || 2400),
    orientation: {
        async lock(value) {
            orientationCalls.push(value);
        },
        unlock() {
            orientationCalls.push('unlock');
        },
    },
};

const context = {
    AbortSignal: { timeout() {} },
    Date: Clock,
    Image: class {
        async decode() {
            throw new Error('Image loading is outside this harness');
        }
    },
    Intl,
    JSON,
    Math,
    Promise,
    URL,
    document,
    window: {
        addEventListener(type, listener) {
            listeners.set(`window:${type}`, listener);
        },
    },
    fetch: async () => {
        throw new Error('Network is outside this harness');
    },
    localStorage: {
        getItem() {
            return null;
        },
        setItem() {},
    },
    screen,
    startWallpaper() {},
    setInterval(callback, delay) { intervals.push({ callback, delay }); },
    setTimeout() {},
};

const source = fs.readFileSync(path.join(__dirname, '..', 'gk.js'), 'utf8');
vm.runInNewContext(source, context, { filename: 'gk.js' });

async function main() {
    listeners.get('document:DOMContentLoaded')();
    assert.equal(elements.get('clock-digital').textContent, '12:15:30', 'clock uses Beijing time');
    assert.equal(elements.get('clock-digital').dateTime, '2026-12-03T12:15:30+08:00', 'clock exposes a valid Beijing datetime');
    assert.equal(elements.get('clock-hour-hand').attributes.get('transform'), 'rotate(7.75 60 60)');
    assert.equal(elements.get('clock-minute-hand').attributes.get('transform'), 'rotate(93 60 60)');
    assert.equal(elements.get('clock-second-hand').attributes.get('transform'), 'rotate(180 60 60)');
    const tick = intervals.find((interval) => interval.delay === 1000).callback;
    now += 1000;
    tick();
    assert.equal(elements.get('clock-digital').textContent, '12:15:31');
    assert.equal(elements.get('clock-second-hand').attributes.get('transform'), 'rotate(186 60 60)');
    now = Date.parse('2026-12-03T16:00:00Z');
    tick();
    assert.equal(elements.get('clock-digital').textContent, '00:00:00', 'clock handles Beijing midnight');
    assert.equal(elements.get('clock-digital').dateTime, '2026-12-04T00:00:00+08:00', 'machine-readable date rolls over at Beijing midnight');
    assert.equal(elements.get('clock-hour-hand').attributes.get('transform'), 'rotate(0 60 60)');
    now = Date.parse('2027-06-08T04:15:30Z');
    tick();
    assert.equal(elements.get('greeting').hidden, false);
    assert.equal(elements.get('clock-digital').textContent, '12:15:30', 'clock keeps ticking during the exam');
    await listeners.get('fullscreen-toggle:click')();

    assert.equal(document.fullscreenElement, hero, 'only the countdown card should enter fullscreen');
    assert.deepEqual(orientationCalls, ['landscape'], 'a phone entering fullscreen should request landscape orientation');
    listeners.get('document:fullscreenchange')();
    assert.equal(elements.get('fullscreen-label').textContent, '退出全屏');

    await listeners.get('fullscreen-toggle:click')();
    listeners.get('document:fullscreenchange')();
    assert.equal(document.fullscreenElement, null, 'the card control should exit fullscreen');
    assert.equal(elements.get('fullscreen-label').textContent, '全屏');
    assert.deepEqual(orientationCalls, ['landscape', 'unlock']);

    await listeners.get('fullscreen-toggle:click')();
    document.fullscreenElement = null;
    listeners.get('document:fullscreenchange')();
    assert.equal(elements.get('fullscreen-label').textContent, '全屏', 'native exit should restore the control');
    assert.deepEqual(orientationCalls, ['landscape', 'unlock', 'landscape', 'unlock']);

    await listeners.get('fullscreen-toggle:click')();
    await listeners.get('document:keydown')({ key: 'Escape' });
    listeners.get('document:fullscreenchange')();
    assert.equal(document.fullscreenElement, null, 'Escape should exit the countdown card');
    assert.equal(elements.get('fullscreen-label').textContent, '全屏');

    hero.requestFullscreen = async () => { throw new Error('Fullscreen denied'); };
    await listeners.get('fullscreen-toggle:click')();
    assert.equal(document.fullscreenElement, null);
    assert.equal(elements.get('fullscreen-label').textContent, '全屏');
    console.log('PASS: Beijing clock hands/ticks/midnight/exam state, card fullscreen, orientation, and exit');
}

main().catch((error) => {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
});
