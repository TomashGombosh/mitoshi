import GLib from 'gi://GLib';

import {engineLines, panelEngine} from '../../extension/panel/engine.js';
import {assertEqual, assertFails, test} from '../harness.js';

// Follows the engine until it is done, as the desktop would.
async function follow(script, {stopAfter = null} = {}) {
    const begin = GLib.get_monotonic_time();
    const lines = [];
    const running = engineLines(['sh', '-c', script], value => {
        lines.push([value, (GLib.get_monotonic_time() - begin) / 1e6]);
        if (lines.length === stopAfter)
            running.stop();
    });
    const outcome = await running.done.then(() => 'done', error => error.message);
    return {lines, outcome, seconds: (GLib.get_monotonic_time() - begin) / 1e6};
}

test('each line arrives as it is printed', async () => {
    const {lines, outcome} = await follow('echo \'{"n": 1}\'; sleep 0.6; echo \'{"n": 2}\'');

    assertEqual([lines.map(([value]) => value.n), outcome], [[1, 2], 'done']);
    assertEqual([lines[0][1] < 0.4, lines[1][1] >= 0.5], [true, true]);
});

test('a failing engine is an error, with what it said', async () => {
    assertEqual((await follow('echo \'{"n": 1}\'; echo "no project folders" >&2; exit 2')).outcome, 'no project folders');
});

test('output that is not JSON is an error, and the rest is still read', async () => {
    const {lines, outcome} = await follow('echo garbage; echo \'{"n": 2}\'');

    assertEqual(lines.map(([value]) => value.n), [2]);
    assertEqual(outcome.includes('JSON'), true);
});

test('stopping ends the engine at once', async () => {
    const {lines, outcome, seconds} = await follow('echo \'{"n": 1}\'; sleep 5; echo \'{"n": 2}\'', {stopAfter: 1});

    assertEqual([lines.length, outcome, seconds < 3], [1, 'Stopped', true]);
});

test('the panel sends only selected IDs and reads a program sample', async () => {
    const commands = [];
    const engine = panelEngine('/main.js', (argv, emit) => {
        commands.push(argv);
        if (argv.at(-1) === 'programs')
            emit({cpu: [], memory: []});
        else
            emit({event: 'checking'});
        return {done: Promise.resolve(), stop() {}};
    });
    const progress = [];
    await engine.clean(['x:a', 'x:b'], event => progress.push(event)).done;
    assertEqual(progress, [{event: 'checking'}]);
    assertEqual(await engine.programs().result, {cpu: [], memory: []});
    assertEqual(commands, [
        ['gjs', '-m', '/main.js', 'clean', '--each', 'x:a', 'x:b'],
        ['gjs', '-m', '/main.js', 'programs'],
    ]);
});

test('program monitoring rejects an empty response', async () => {
    const engine = panelEngine('/main.js', () => ({done: Promise.resolve(), stop() {}}));
    await assertFails(() => engine.programs().result, /no program readings/);
});

test('stopping a program sample cancels the underlying run', async () => {
    const engine = panelEngine('/main.js', () => {
        let cancel;
        const done = new Promise((_resolve, reject) => (cancel = reject));
        return {done, stop: () => cancel(new Error('Stopped'))};
    });
    const sample = engine.programs();
    sample.stop();
    await assertFails(() => sample.result, /Stopped/);
});

test('a failed launch returns a stoppable run for scans, cleanup and program samples', async () => {
    const engine = panelEngine('/main.js', (_argv, emit) =>
        engineLines(['/nonexistent/mitoshi-engine'], emit));
    const lines = [];
    const report = line => lines.push(line);

    const scan = engine.scan(false, report);
    scan.stop();
    await assertFails(() => scan.done, /mitoshi-engine/);

    const cleanup = engine.clean(['cache:a'], report);
    await assertFails(() => cleanup.done, /mitoshi-engine/);

    const sample = engine.programs();
    sample.stop();
    await assertFails(() => sample.result, /mitoshi-engine/);
    assertEqual(lines, []);
});
