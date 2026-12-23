import {output} from '../../extension/engine/adapters/run.js';
import {lowPriority, panelEngine} from '../../extension/panel/engine.js';
import {Scanner} from '../../extension/panel/scanner.js';
import {assertEqual, test} from '../harness.js';

const ENGINE = '/opt/mitoshi/engine/main.js';
const SCAN = ['gjs', '-m', ENGINE, 'scan', '--each'];
const finding = (id, sizeBytes) =>
    ({id, label: id, kind: 'rebuildable', sizeBytes, effect: 'x', blockers: [], details: {}});

// An engine the test drives by hand: it prints lines and ends when told to.
function fakeEngine() {
    const runs = [];
    const run = (argv, onLine) => {
        let end;
        const done = new Promise((resolve, reject) => (end = {resolve, reject}));
        const engine = {
            argv, done, stopped: false,
            print: line => onLine(line),
            end: (failure = null) => failure ? end.reject(new Error(failure)) : end.resolve(),
            stop() {
                engine.stopped = true;
                end.reject(new Error('Stopped'));
            },
        };
        runs.push(engine);
        return engine;
    };
    return {runs, run};
}

function memoryStore(saved = null) {
    const store = {
        saves: [], cleared: 0, destroyed: false,
        load: () => Promise.resolve(saved),
        save: snapshot => store.saves.push(snapshot),
        clear: () => store.cleared++,
        destroy: () => (store.destroyed = true),
    };
    return store;
}

// Lets the promises the scanner chains run their course.
const settled = async () => {
    for (let i = 0; i < 5; i++)
        await null;
};

function scanner({saved = null, now = () => 5000} = {}) {
    const engine = fakeEngine();
    const store = memoryStore(saved);
    const scans = new Scanner({engine: panelEngine(ENGINE, engine.run), store, now});
    let changes = 0;
    scans.watch(() => changes++);
    return {scans, engine, store, changes: () => changes};
}

const ids = scans => scans.advice.findings.map(({id}) => id);

test('a scan from the panel runs at normal priority, a background one at the lowest', () => {
    const {scans, engine} = scanner();
    scans.scan();
    scans.scan({background: true});

    assertEqual(engine.runs[0].argv, SCAN);
    assertEqual(engine.runs[1].argv, lowPriority(SCAN));
    assertEqual(engine.runs[1].argv.length > SCAN.length, true);
});

test('the lowest priority reaches the programs the engine starts', () => {
    const said = output(lowPriority(['sh', '-c', 'cut -d" " -f19 /proc/self/stat; ionice -p $$']));
    assertEqual(said.trim().split('\n'), ['19', 'idle']);
});

test('each check shows as it reports, and the finished scan is saved', async () => {
    const {scans, engine, store, changes} = scanner();
    scans.scan();
    engine.runs[0].print({check: 'caches', findings: [finding('cache:a', 3)], errors: []});

    assertEqual([scans.scanning, ids(scans), changes()], [true, ['cache:a'], 2]);

    engine.runs[0].end();
    await settled();
    assertEqual([scans.scanning, scans.advice.finishedAt, scans.advice.failure], [false, 5000, null]);
    assertEqual(store.saves, [scans.advice.snapshot()]);
});

test('a failed scan is saved with what went wrong', async () => {
    const {scans, engine, store} = scanner();
    scans.scan();
    engine.runs[0].end('gjs is missing');
    await settled();

    assertEqual([scans.scanning, scans.advice.scanning], [false, false]);
    assertEqual([scans.advice.failure, store.saves.length], ['gjs is missing', 1]);
});

test('the saved scan is shown when the extension starts again', async () => {
    const {scans: first, engine} = scanner();
    first.scan();
    engine.runs[0].print({check: 'Trash', findings: [{...finding('trash:1', 2), kind: 'permanent'}], errors: []});
    engine.runs[0].end();
    await settled();

    const {scans, changes} = scanner({saved: first.advice.snapshot()});
    await scans.loaded;

    assertEqual([ids(scans), scans.advice.finishedAt, scans.scanning, changes()], [['trash:1'], 5000, false, 1]);
});

test('only a change of the ticking setting draws the list again, and it outlasts a cleanup', () => {
    const {scans, changes} = scanner();
    const drawn = [true, true, false, false, true].map(on => {
        const before = changes();
        scans.preselect(on);
        return changes() - before;
    });
    assertEqual(drawn, [1, 0, 1, 0, 1]);

    scans.forget();
    assertEqual(scans.advice.preselect, true);
});

test('a scan started before the saved one is read wins', async () => {
    const saved = {finishedAt: 1, failure: null, lines: [{check: 'caches', findings: [finding('cache:old', 1)], errors: []}]};
    const {scans} = scanner({saved});
    scans.scan();
    await scans.loaded;

    assertEqual([ids(scans), scans.advice.scanning], [[], true]);
});

test('a new scan stops the one running, and its lines no longer count', async () => {
    const {scans, engine, store} = scanner();
    scans.scan({background: true});
    scans.scan();
    engine.runs[0].print({check: 'caches', findings: [finding('cache:late', 1)], errors: []});
    await settled();

    assertEqual([engine.runs[0].stopped, ids(scans), scans.scanning, store.saves.length], [true, [], true, 0]);
});

test('stopping keeps what was found; forgetting clears it, also from the file', async () => {
    const {scans, engine, store} = scanner();
    scans.scan();
    engine.runs[0].print({check: 'caches', findings: [finding('cache:a', 1)], errors: []});
    scans.stop();
    await settled();

    assertEqual([engine.runs[0].stopped, scans.scanning, scans.advice.scanning, ids(scans)], [true, false, false, ['cache:a']]);

    scans.forget();
    assertEqual([ids(scans), scans.advice.finishedAt, store.cleared], [[], null, 1]);
});

test('once destroyed, nothing runs, nothing is saved and nobody is told', async () => {
    const {scans, engine, store, changes} = scanner();
    scans.scan();
    const before = changes();
    scans.destroy();
    engine.runs[0].print({check: 'caches', findings: [finding('cache:late', 1)], errors: []});
    await settled();

    assertEqual([engine.runs[0].stopped, scans.scanning, changes()], [true, false, before]);
    assertEqual([ids(scans), store.saves, store.destroyed], [[], [], true]);
});
