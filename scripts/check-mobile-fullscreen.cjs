const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const listeners = new Map();
const elements = new Map();
const hero = makeElement('hero');

function makeElement(id) {
    return {
        id,
        hidden: false,
        textContent: id === 'quote-source' ? '一言' : '',
        style: {
            setProperty() {},
            removeProperty() {},
        },
        setAttribute() {},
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
    Date,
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
    setInterval() {},
    setTimeout() {},
};

const source = fs.readFileSync(path.join(__dirname, '..', 'gk.js'), 'utf8');
vm.runInNewContext(source, context, { filename: 'gk.js' });

async function main() {
    listeners.get('document:DOMContentLoaded')();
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
    console.log('PASS: card fullscreen, landscape lock, control/native exit, and rejected request');
}

main().catch((error) => {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
});
