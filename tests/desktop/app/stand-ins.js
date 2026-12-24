// Stand-ins for what the panel is given: an engine that does only what a test
// tells it to, and helpers to read what a screen says.
import {Explanations} from '../../../desktop/app/core/explain.js';
import {Panel} from '../../../desktop/app/core/panel.js';
import {Scanner} from '../../../extension/panel/scanner.js';
import {SCAN} from '../../app/findings.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

// A promise a test settles when it wants to.
function pending() {
    const one = {};
    one.done = new Promise((resolve, reject) => Object.assign(one, {finish: resolve, fail: reject}));
    one.done.catch(() => {});
    return one;
}

/** An engine that writes down what it is asked for, and waits to be told how it ends. */
export function standInEngine() {
    const engine = {
        calls: [],
        scans: [],
        cleanup: null,
        scan(background, onReport) {
            const scan = Object.assign(pending(), {background, onReport, stopped: false});
            scan.stop = () => {
                scan.stopped = true;
                scan.fail(new Error('Stopped'));
            };
            engine.scans.push(scan);
            engine.calls.push(['scan']);
            return scan;
        },
        clean(ids, onProgress) {
            engine.calls.push(['clean', ...ids]);
            engine.cleanup = Object.assign(pending(), {ids, onProgress});
            // As the real one: nothing to stop it with.
            return {done: engine.cleanup.done};
        },
        programs: () => ({result: new Promise(() => {}), stop() {}}),
    };
    return engine;
}

/** A panel with stand-ins around it, and what a test needs to use it. */
export function standInPanel({explanations = null, now = () => 1000} = {}) {
    const engine = standInEngine();
    const store = {saved: [], cleared: 0, load: async () => null, save: snapshot => store.saved.push(snapshot),
        clear: () => store.cleared++, destroy() {}};
    const scanner = new Scanner({engine, store, now});
    const poses = [];
    const desktop = {closed: 0, opened: [], preferences: 0,
        close: () => desktop.closed++, openFolder: path => desktop.opened.push(path), openPreferences: () => desktop.preferences++};
    const panel = new Panel({
        engine, scanner, desktop, now,
        explanations: new Explanations({settings: {explanations}, lookupKey: async () => null, fetch: null, changed() {},
            identity: {home: '/home/me', username: 'me'}}),
        setPose: pose => poses.push(pose),
        changed() {},
    });
    return {
        panel, engine, scanner, store, poses, desktop,
        cleanups: () => engine.calls.filter(([name]) => name === 'clean').map(([, ...ids]) => ids),
        /** Lets the scan that runs find everything and end. */
        async found(lines = SCAN) {
            const scan = engine.scans.at(-1);
            lines.forEach(line => scan.onReport(line));
            scan.finish();
            await settle();
        },
        settle,
    };
}

/** Every part of a screen, the outermost first. */
export function partsOf(part) {
    return typeof part === 'string' ? [] : [part, ...part.children.flatMap(partsOf)];
}

/** What a screen says, line by line. */
export const wordsOf = part => typeof part === 'string' ? part
    : part.children.map(wordsOf).filter(words => words !== '').join('\n');

/** What can be pressed or changed on a screen: `{act, arg, disabled, words}`. */
export const controlsOf = view => partsOf(view).filter(part => part.act !== undefined)
    .map(part => ({act: part.act, arg: part.arg, disabled: part.disabled === true, words: wordsOf(part)}));
