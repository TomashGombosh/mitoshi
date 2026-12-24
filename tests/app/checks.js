// Runs in Electron, from start.js: starts the app with a stand-in engine and uses its
// windows as a person would, with presses of the mouse and the keys. Each check adds a
// line to report.jsonl, which app.test.js reads. Nothing here reaches the real engine,
// the user's settings or their keys: app.test.js gives this a home folder of its own.
import assert from 'node:assert/strict';
import {appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

import {app, BrowserWindow, dialog, nativeTheme, screen} from 'electron';

import {startApp} from '../../desktop/app/app.js';
import {appEngine, nodeCommand} from '../../desktop/app/core/engine.js';
import {placesOn} from '../../desktop/app/core/places.js';
import {size} from '../../desktop/app/core/size.js';
import {answer} from '../../desktop/app/shell/pages.js';
import {slashed} from '../../desktop/engine/adapters/folders.js';
import {WOLF_POSITIONS, wolfPlace} from '../../extension/engine/domain/settings.js';
import {API, ATLAS, NPM_CACHE, OLD_UI, VIDEOS} from './findings.js';
import {seenBySystem} from './windows.js';

const folder = process.env.MITOSHI_TEST_FOLDER;
const home = slashed(realpathSync(homedir()));
const projects = `${home}/code`;
mkdirSync(projects);

// The windows appear, but never take the keyboard from whoever runs the tests.
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.focus = () => {};
app.focus = () => {};

// ----- Stand-ins for what the app is given -----

const places = placesOn();
const command = nodeCommand(fileURLToPath(new URL('./stand-in-engine.js', import.meta.url)));
const engine = appEngine({...command, env: {...command.env, MITOSHI_STAND_IN: folder, MITOSHI_STAND_IN_SUGGESTION: projects}});

const calm = {cpu: 24, memoryAvailable: 40, diskUsed: 60,
    memory: {totalBytes: 16e9, availableBytes: 6.4e9}, disk: {usedBytes: 150e9, freeBytes: 100e9, usedPercent: 60}};
const full = {...calm, diskUsed: 95, disk: {usedBytes: 243e9, freeBytes: 13e9, usedPercent: 95}};
let reading = calm;
let readings = 0;
const meters = {read: async () => ({...reading, at: 5 * readings++})};

const saved = {keys: new Map(), login: false, notices: [], opened: [], requests: []};
const keys = {
    place: 'the stand-in',
    lookup: async provider => saved.keys.get(provider) ?? null,
    store: async (provider, key) => void saved.keys.set(provider, key),
    clear: async provider => saved.keys.delete(provider),
};
const login = {
    available: true,
    get on() {
        return saved.login;
    },
    set on(on) {
        saved.login = on;
    },
};
const fetch = async (url, {headers, body}) => {
    saved.requests.push({url, headers, body});
    return new Response(JSON.stringify({choices: [{message: {content: 'Dependencies npm can install again.'}}]}));
};
let chosenFolder = null;
dialog.showOpenDialog = async () => chosenFolder === null ? {canceled: true, filePaths: []}
    : {canceled: false, filePaths: [chosenFolder]};

// ----- Looking at a page and pressing what it shows -----

// Long enough for a slow computer: a check that passes never waits this long.
async function until(check, what, ms = 20000) {
    const end = Date.now() + ms;
    for (;;) {
        const value = await check();
        if (value)
            return value;
        if (Date.now() > end)
            throw new Error(`Waited in vain for ${what}`);
        await wait(40);
    }
}

const inPage = (window, script) => window.webContents.executeJavaScript(script, true);
const wordsOf = window => inPage(window, 'document.body.innerText');
const shows = (window, words, ms) =>
    until(async () => (await wordsOf(window)).includes(words), `“${words}” in ${window.getTitle()}`, ms);

// Finds a control by what a person reads on it, and says where it is.
const find = name => `(() => {
    const nameOf = control => (control.getAttribute('aria-label') ?? (control.closest('label') ?? control).innerText).trim();
    const control = [...document.querySelectorAll('button, input, select')]
        .find(one => nameOf(one) === ${JSON.stringify(name)} || nameOf(one).startsWith(${JSON.stringify(`${name}\n`)}));
    if (!control)
        return null;
    control.scrollIntoView({block: 'center'});
    const {x, y, width, height} = control.getBoundingClientRect();
    return {x: Math.round(x + width / 2), y: Math.round(y + height / 2), disabled: control.disabled, checked: control.checked};
})()`;

const controlIn = (window, name) => until(() => inPage(window, find(name)), `${name} in ${window.getTitle()}`);

/** Presses the mouse on a control, as a person would. A control that is off stays off. */
async function press(window, name) {
    const {x, y} = await controlIn(window, name);
    for (const type of ['mouseDown', 'mouseUp'])
        window.webContents.sendInputEvent({type, x, y, button: 'left', clickCount: 1});
    // Until the page has heard of it, and the app of what the page asks for.
    await wait(80);
}

function key(window, keyCode, {repeated = false} = {}) {
    const modifiers = repeated ? ['isAutoRepeat'] : [];
    for (const type of ['keyDown', 'char', 'keyUp'])
        window.webContents.sendInputEvent({type, keyCode, modifiers});
    return wait(80);
}

// ----- What reached the engine and the settings -----

const inFolder = name => join(folder, name);
const calls = () => existsSync(inFolder('calls.jsonl'))
    ? readFileSync(inFolder('calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
const cleanups = () => calls().filter(call => call.command === 'clean').map(call => call.args);
const pace = times => writeFileSync(inFolder('pace.json'), JSON.stringify(times));
const settings = () => JSON.parse(readFileSync(places.settings, 'utf8'));
const isRunning = pid => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

const report = line => appendFileSync(inFolder('report.jsonl'), `${JSON.stringify(line)}\n`);

// Pictures of what the windows show, for people to look at: only when asked for.
const pictures = process.env.MITOSHI_TEST_PICTURES;
async function picture(window, name) {
    if (!pictures)
        return;
    mkdirSync(pictures, {recursive: true});
    // Once it has drawn what it was last told.
    await inPage(window, 'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
    writeFileSync(join(pictures, `${name}.png`), (await window.webContents.capturePage()).toPNG());
}

async function check(name, run) {
    try {
        await run();
        report({name});
    } catch (error) {
        report({name, error: error.stack});
    }
}

// ----- The run -----

// Nothing is ticked for the user, so that every tick below is one the test made.
mkdirSync(join(places.settings, '..'), {recursive: true});
writeFileSync(places.settings, `${JSON.stringify({preselect: false, kept: 'by another version'})}\n`);

// Not awaited here: Electron is ready only once this file has run to its end.
startApp({places, engine, meters, keys, login, fetch,
    power: {onBattery: false, powerSaver: false},
    notify: notice => saved.notices.push(notice),
    openFolder: path => saved.opened.push(path),
}).then(run).catch(error => {
    console.error(error);
    app.exit(1);
});

async function run(parts) {
    const {panelWindow, preferencesWindow, wolf, tray} = parts;
    const panel = panelWindow.window;
    const menuItem = label => tray.menu.items.find(item => item.label === label);
    // A moment after it was closed: sooner, the press on the icon counts as the one that closed it.
    const openPanel = async () => {
        await wait(350);
        tray.icon.emit('click');
        await until(() => panel.isVisible(), 'the panel');
    };
    const wolfShows = () => inPage(wolf.window,
        '[...document.querySelectorAll("#wolf img")].map(image => image.src.split("/").at(-1)).join(" ")');
    const wolfMoves = () => inPage(wolf.window, 'document.getElementById("wolf").style.transform.startsWith("scaleY")');
    // With what his page knows, should he not: that tells a hidden page from a system that wants less motion.
    const breathes = what => until(wolfMoves, what).catch(async error => {
        throw new Error(`${error.message}: ${await inPage(wolf.window, `JSON.stringify({hidden: document.hidden,
            reduced: matchMedia('(prefers-reduced-motion: reduce)').matches})`)}`);
    });
    // The test says how much motion the system wants, and does not take the computer's word
    // for it: Windows Server asks for less from the start.
    const {debugger: tools} = wolf.window.webContents;
    tools.attach();
    const prefer = value => tools.sendCommand('Emulation.setEmulatedMedia',
        {features: [{name: 'prefers-reduced-motion', value}]});
    await prefer('no-preference');

    await check('the wolf stands in his corner, drawn in layers and moving', async () => {
        await until(() => wolf.window.isVisible(), 'the wolf');
        const {workArea} = screen.getPrimaryDisplay();
        assert.deepEqual(wolf.window.getBounds(), {...wolfPlace('bottom-right', workArea, 256), width: 256, height: 256});
        assert.equal(await wolfShows(), ['base', 'ear-left', 'ear-right', 'eyes-open', 'eyes-closed']
            .map(part => `mitoshi-watch-${part}.png`).join(' '));
        await until(() => inPage(wolf.window, '[...document.images].every(image => image.complete && image.naturalWidth === 512)'),
            'his pictures to load');
        await breathes('the wolf to breathe');
        await picture(wolf.window, 'wolf');
    });

    await check('clicks pass through the wolf, and he takes no focus and no place among the windows', () => {
        assert.equal(wolf.window.isFocusable(), false);
        assert.equal(wolf.window.isFocused(), false);
        assert.equal(wolf.window.isAlwaysOnTop(), true);
        const seen = seenBySystem(wolf.window, folder);
        assert.equal(seen.takesClicks, false);
        assert.equal(seen.isListed, false);
        assert.notEqual(seen.takesFocus, true);
    });

    await check('the tray icon opens the panel beside it, inside the work area', async () => {
        assert.equal(tray.icon.isDestroyed(), false);
        assert.deepEqual(tray.menu.items.filter(item => item.type !== 'separator').map(item => item.label),
            ['Open Mitoshi', 'Show Mitoshi', 'Preferences', 'Quit']);
        tray.icon.emit('click');
        await until(() => panel.isVisible(), 'the panel');
        const bounds = panel.getBounds();
        const {workArea: area} = screen.getDisplayMatching(bounds);
        assert.equal(bounds.width, 420);
        assert.ok(bounds.x >= area.x && bounds.x + bounds.width <= area.x + area.width, JSON.stringify({bounds, area}));
        assert.ok(bounds.y >= area.y && bounds.y + bounds.height <= area.y + area.height, JSON.stringify({bounds, area}));
        // The other way round from the wolf: the same question finds a window that does take
        // clicks, once the system has put it in front.
        await until(() => seenBySystem(panel, folder).takesClicks, 'the system to find the panel under the pointer');
    });

    await check('the overview shows the readings, the programs and what the scan found', async () => {
        await shows(panel, 'Checked just now');
        const words = await wordsOf(panel);
        for (const expected of ['All is well', `Review ${size(840e6 + 620e6 + 320e6)} of cleanup options.`,
            'Processor', '24%', 'Memory', `${size(9.6e9)} of ${size(16e9)}`, 'Disk', `${size(150e9)} of ${size(250e9)}`,
            'Using the most processor', 'Code', '12%', 'Firefox', '7.0%', 'Using the most memory', size(2.1e9),
            'Review advice'])
            assert.ok(words.includes(expected), `${expected} in:\n${words}`);
        assert.deepEqual(calls().map(call => [call.command, ...call.args]).filter(([name]) => name !== 'programs'),
            [['scan', '--each']]);
        await picture(panel, 'overview');
    });

    await check('every item starts unticked, locked and reported items cannot be ticked, and Submit waits', async () => {
        await press(panel, 'Review advice');
        await shows(panel, 'Review cleanup');
        const words = await wordsOf(panel);
        for (const expected of ['Every item starts unchecked.', `Git worktrees · ${size(620e6)} can be freed`,
            'Locked · in use by Node.js', 'No commit or change for 30 days or more', 'Permanent', 'Needs rebuilding', 'Safe',
            'Manual review', 'Nothing selected'])
            assert.ok(words.includes(expected), `${expected} in:\n${words}`);
        for (const {label} of [ATLAS, OLD_UI, NPM_CACHE])
            assert.equal((await controlIn(panel, label)).checked, false, label);
        for (const {label} of [API, VIDEOS])
            assert.equal(await inPage(panel, find(label)), null, `${label} has no box to tick`);

        assert.equal((await controlIn(panel, 'Submit')).disabled, true);
        await press(panel, 'Submit');
        assert.ok((await wordsOf(panel)).includes('Review cleanup'));
        assert.deepEqual(cleanups(), []);
    });

    await check('the page cannot ask for a removal the user did not confirm', async () => {
        // As a page gone wrong might: it can only use what the bridge offers.
        await inPage(panel, `
        window.mitoshi.act('remove', 1);
        window.mitoshi.act('remove', {ids: [${JSON.stringify(ATLAS.id)}]});
        window.mitoshi.act('tick', {id: ${JSON.stringify(API.id)}, on: true});
        window.mitoshi.act('tick', {id: '/', on: true});
        window.mitoshi.act('tick', null);
        window.mitoshi.act('remove');
        window.mitoshi.act('fit', 'tall');
        window.mitoshi.act('__proto__', {});
        window.mitoshi.act('clean', [${JSON.stringify(ATLAS.id)}]);`);
        assert.equal(await inPage(panel, 'Object.keys(window.mitoshi).join()'), 'act,follow');
        assert.equal(await inPage(panel, 'typeof require + typeof process + typeof module'), 'undefinedundefinedundefined');
        await wait(300);
        const words = await wordsOf(panel);
        assert.ok(words.includes('Review cleanup') && words.includes('Nothing selected'), words);
        assert.deepEqual(cleanups(), []);
    });

    await check('a ticked item goes to a confirmation that lists it, and leaving that removes nothing', async () => {
        await press(panel, ATLAS.label);
        await shows(panel, `${size(ATLAS.sizeBytes)} selected`);
        for (const theme of pictures ? ['light', 'dark'] : []) {
            nativeTheme.themeSource = theme;
            await wait(300);
            await picture(panel, `advice-${theme}`);
        }
        nativeTheme.themeSource = 'system';
        await press(panel, 'Submit');
        await shows(panel, 'Confirm removal');
        const words = await wordsOf(panel);
        assert.ok(words.includes('Only the items below will be removed. Each is checked again first.'), words);
        assert.ok(words.includes(ATLAS.label) && words.includes(`Remove ${size(ATLAS.sizeBytes)}`), words);
        for (const {label} of [API, OLD_UI, NPM_CACHE, VIDEOS])
            assert.ok(!words.includes(label), `${label} is not listed`);

        await press(panel, 'Back');
        await shows(panel, 'Review cleanup');
        assert.equal((await controlIn(panel, ATLAS.label)).checked, true);
        assert.deepEqual(cleanups(), []);
    });

    await check('a key held down on Submit does not go on to press Remove', async () => {
        await inPage(panel, `${find('Submit')} && [...document.querySelectorAll('button')].find(one => one.innerText === 'Submit').focus()`);
        await key(panel, 'Enter');
        await shows(panel, 'Confirm removal');
        for (let count = 0; count < 5; count++)
            await key(panel, 'Enter', {repeated: true});
        await key(panel, 'Enter');
        await wait(300);
        assert.ok((await wordsOf(panel)).includes('Confirm removal'));
        assert.deepEqual(cleanups(), []);
    });

    await check('closing the panel on the confirmation asks again, and the permanent item is called out', async () => {
        panel.emit('blur');
        assert.equal(panelWindow.isOpen, false);
        assert.equal(panel.isVisible(), false);
        // The click that takes the focus away is the one on the icon: it must not open the panel again.
        tray.icon.emit('click');
        assert.equal(panelWindow.isOpen, false);
        await openPanel();
        await shows(panel, 'Review cleanup');

        await press(panel, OLD_UI.label);
        await press(panel, 'Submit');
        await shows(panel, 'Permanent removal');
        const words = await wordsOf(panel);
        for (const expected of ['Items marked permanent cannot be brought back, by Git or by Mitoshi.',
            'Ignored files and folders that go with it:', '.env\nbuild/cache.db', `Remove ${size(840e6 + 620e6)}`])
            assert.ok(words.includes(expected), `${expected} in:\n${words}`);
        assert.equal(await inPage(panel, '[...document.querySelectorAll("button")].at(-2).className'), 'danger');
        await picture(panel, 'confirm');
        await press(panel, 'Back');
        await press(panel, OLD_UI.label);
        await shows(panel, `${size(ATLAS.sizeBytes)} selected`);
        assert.deepEqual(cleanups(), []);
    });

    await check('Explain shows what would be sent, and sends it only on Send', async () => {
        writeFileSync(places.settings, `${JSON.stringify({...settings(), explanations: {provider: 'OpenRouter', model: 'openrouter/free'}})}\n`);
        saved.keys.set('OpenRouter', 'sk-or-v1-a-stand-in');
        await press(panel, `Explain ${ATLAS.label}`);
        await shows(panel, 'What will be sent to OpenRouter');
        const shown = await wordsOf(panel);
        assert.ok(shown.includes('"model": "openrouter/free"') && shown.includes('node_modules'), shown);
        assert.ok(!shown.includes('sk-or-v1'), 'the key is not shown');
        await press(panel, 'Cancel');
        await wait(200);
        assert.deepEqual(saved.requests, []);

        await press(panel, `Explain ${ATLAS.label}`);
        await press(panel, 'Send');
        await shows(panel, 'AI explanation · OpenRouter\nDependencies npm can install again.');
        await inPage(panel, `[...document.querySelectorAll('p')].find(one => one.innerText.startsWith('AI explanation'))
            .scrollIntoView({block: 'center'})`);
        await picture(panel, 'explain');
        assert.equal(saved.requests.length, 1);
        const [{url, headers, body}] = saved.requests;
        assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
        assert.equal(headers.Authorization, 'Bearer sk-or-v1-a-stand-in');
        assert.ok(!body.includes(home) && !body.includes(ATLAS.id), body);
        assert.deepEqual(cleanups(), []);
    });

    await check('Remove sends exactly the confirmed ids to the engine, and the result says what went', async () => {
        await press(panel, 'Submit');
        await shows(panel, 'Confirm removal');
        await press(panel, `Remove ${size(ATLAS.sizeBytes)}`);
        await shows(panel, `${size(ATLAS.sizeBytes)} freed`);
        assert.ok((await wordsOf(panel)).includes('Cleanup finished.'));
        await picture(panel, 'result');
        assert.deepEqual(cleanups(), [['--each', ATLAS.id]]);
        assert.equal(tray.pose, 'play');
        assert.equal(await wolfShows(), 'mitoshi-play.png');
        assert.equal(await wolfMoves(), false, 'a still picture does not move');

        await press(panel, 'Done');
        await shows(panel, 'Review advice');
        await until(async () => (await wolfShows()).startsWith('mitoshi-watch-base.png'), 'the wolf to watch again');
        await shows(panel, 'Checked just now');
        assert.deepEqual(cleanups(), [['--each', ATLAS.id]]);
    });

    await check('closing the panel stops a scan', async () => {
        pace({scanMs: 60000});
        rmSync(inFolder('scan-started'));
        rmSync(inFolder('scan-finished'));
        await press(panel, 'Review advice');
        await press(panel, 'Check again');
        const scan = Number(await until(() => existsSync(inFolder('scan-started')) && readFileSync(inFolder('scan-started'), 'utf8'),
            'a scan to start'));
        assert.equal(isRunning(scan), true);
        await key(panel, 'Escape');
        assert.equal(panelWindow.isOpen, false);
        await until(() => !isRunning(scan), 'the scan to end');
        assert.equal(existsSync(inFolder('scan-finished')), false);
        pace({});
    });

    await check('preferences refuse the home folder and save every change at once', async () => {
        menuItem('Preferences').click();
        const preferences = await until(() => preferencesWindow.window, 'the preferences');
        await shows(preferences, 'No folders chosen yet');
        await shows(preferences, '3 Git checkouts');

        chosenFolder = home;
        await press(preferences, 'Add a project folder…');
        await shows(preferences, 'Choose a folder inside your home folder, not all of it');
        assert.equal(settings().projectFolders, undefined);

        chosenFolder = projects;
        await press(preferences, 'Add a project folder…');
        await until(() => settings().projectFolders, 'the folder to be saved');
        assert.deepEqual(settings().projectFolders, ['~/code']);
        assert.ok(!(await wordsOf(preferences)).includes('3 Git checkouts'), 'a chosen folder is no longer suggested');
        await press(preferences, 'Add a folder to ignore…');
        await until(() => settings().ignore?.length, 'the ignored folder to be saved');

        await press(preferences, 'Check in the background');
        await until(() => settings().backgroundScans === false, 'the switch to be saved');
        await press(preferences, 'Open Mitoshi at login');
        await until(() => saved.login, 'opening at login');

        await inPage(preferences, `(() => {
        const corner = document.querySelector('select[aria-label="Corner"]');
        corner.value = 'top-left';
        corner.dispatchEvent(new Event('change', {bubbles: true}));
    })()`);
        await until(() => settings().wolfPosition === 'top-left', 'the corner to be saved');
        const {workArea} = screen.getPrimaryDisplay();
        assert.deepEqual(wolf.window.getBounds(), {...wolfPlace('top-left', workArea, 256), width: 256, height: 256});
        assert.equal(settings().kept, 'by another version');
        assert.deepEqual(settings().explanations, {provider: 'OpenRouter', model: 'openrouter/free'});
        assert.ok(!readFileSync(places.settings, 'utf8').includes('sk-or-v1'), 'no key in the settings file');
        await picture(preferences, 'preferences');
        preferences.close();
    });

    await check('he goes back to his corner when the displays change, and hides when asked', async () => {
        const {workArea} = screen.getPrimaryDisplay();
        wolf.window.setBounds({x: workArea.x + 300, y: workArea.y + 200, width: 256, height: 256});
        screen.emit('display-metrics-changed');
        assert.deepEqual(wolf.window.getBounds(), {...wolfPlace('top-left', workArea, 256), width: 256, height: 256});
        assert.ok(WOLF_POSITIONS.includes(settings().wolfPosition));

        // A click on the item ticks and unticks it, as the menu does.
        const show = menuItem('Show Mitoshi');
        show.click();
        assert.equal(show.checked, false);
        assert.equal(wolf.window.isVisible(), false);
        await until(async () => !await wolfMoves(), 'the hidden wolf to stand still');
        show.click();
        await until(() => wolf.window.isVisible(), 'the wolf');
        await breathes('the wolf to breathe again');
    });

    await check('he stands still when the system asks for less motion', async () => {
        await prefer('reduce');
        await until(async () => !await wolfMoves(), 'the wolf to stand still');
        await prefer('no-preference');
        await breathes('the wolf to breathe again');
    });

    await check('the pages can load nothing but their own files', async () => {
        const refused = await inPage(wolf.window, `new Promise(done => {
        document.addEventListener('securitypolicyviolation', event => done(event.violatedDirective), {once: true});
        document.body.append(Object.assign(new Image(), {src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}));
    })`);
        assert.equal(refused, 'img-src');
        // Not even its own files by other means than a tag in the page.
        assert.equal(await inPage(wolf.window, 'fetch("/desktop/app/pages/wolf.css").then(() => "read", () => "refused")'),
            'refused');
        // A script is allowed by the page's policy, so here it is the app that refuses the file.
        const load = path => inPage(wolf.window, `new Promise(done => {
            const script = Object.assign(document.createElement('script'), {type: 'module', src: ${JSON.stringify(path)}});
            script.onload = () => done('loaded');
            script.onerror = () => done('refused');
            document.head.append(script);
        })`);
        assert.equal(await load('/extension/wolf/motion.js'), 'loaded');
        for (const path of ['/desktop/app/main.js', '/desktop/app/core/panel.js', '/desktop/app/package.json',
            '/desktop/app/pages/%2e%2e/main.js', '/extension/engine/cli.js', 'mitoshi://other/extension/wolf/motion.js'])
            assert.equal(await load(path), 'refused', path);
        for (const path of ['desktop/app/main.js', 'desktop/app/pages/../main.js', 'etc/passwd', '']) {
            const {status} = await answer({url: `mitoshi://app/${path}`, method: 'GET'});
            assert.equal(status, 404, path);
        }
        assert.equal((await answer({url: 'mitoshi://app/desktop/app/pages/wolf.css', method: 'POST'})).status, 404);
        const before = wolf.window.webContents.getURL();
        await inPage(wolf.window, 'location.href = "https://example.invalid/"; window.open("https://example.invalid/")');
        await wait(200);
        assert.equal(wolf.window.webContents.getURL(), before);
        assert.equal(BrowserWindow.getAllWindows().length, 2);
    });

    await check('a nearly full disk makes him howl and tells the user once', async () => {
        reading = full;
        await parts.read();
        assert.equal(tray.pose, 'howl');
        assert.equal(await until(wolfShows, 'the wolf'), 'mitoshi-howl.png');
        await picture(wolf.window, 'wolf-howl');
        assert.equal(saved.notices.length, 1);
        assert.equal(saved.notices[0].title, 'Disk nearly full');
        assert.ok(saved.notices[0].body.startsWith(`Disk 95% used, ${size(13e9)} free. Mitoshi found `), saved.notices[0].body);
        assert.equal(typeof JSON.parse(readFileSync(places.state, 'utf8')).howlNotifiedAt, 'number');
    });

    // Last: the app ends with it. What it finds is reported as the app goes.
    await check('a cleanup that has started is not stopped by closing the panel', async () => {
        pace({cleanMs: 2500});
        rmSync(inFolder('clean-finished'));
        // It opens where it was closed, and checks again, as the last scan was stopped.
        await openPanel();
        await shows(panel, 'Review cleanup');
        await press(panel, NPM_CACHE.label);
        await press(panel, 'Submit');
        await press(panel, `Remove ${size(NPM_CACHE.sizeBytes)}`);
        await shows(panel, `Removing ${NPM_CACHE.label} · 1 of 1`);
        await picture(panel, 'cleaning');
        assert.equal(tray.pose, 'patrol');
        await key(panel, 'Escape');
        assert.equal(panelWindow.isOpen, false);
        assert.equal(existsSync(inFolder('clean-finished')), false);
    });

    const askedAt = Date.now();
    let asked = 0;
    app.on('before-quit', () => asked++);
    app.on('quit', () => {
        const finished = existsSync(inFolder('clean-finished'));
        report({
            name: 'quitting during a cleanup waits for it to finish',
            ...!(finished && Date.now() - askedAt > 1000 && asked === 2) &&
                {error: `finished: ${finished}, after ${Date.now() - askedAt} ms, asked ${asked} times`},
        });
        report({name: 'only the confirmed ids ever reached the engine',
            ...JSON.stringify(cleanups()) !== JSON.stringify([['--each', ATLAS.id], ['--each', NPM_CACHE.id]]) &&
                {error: JSON.stringify(cleanups())}});
        report({name: 'end'});
    });
    menuItem('Quit').click();
}
