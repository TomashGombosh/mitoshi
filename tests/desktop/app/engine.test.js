// How the app runs the engine: with a list of arguments, reading a line of JSON at
// a time, able to stop a scan with all it started, and unable to stop a cleanup.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {constants, getPriority, tmpdir} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';
import {after, test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';

import {appEngine, engineLines, nodeCommand} from '../../../desktop/app/core/engine.js';

const folder = mkdtempSync(join(tmpdir(), 'mitoshi-engine-'));
// What a test started and a failure may have left running.
const started = [];
after(() => {
    for (const pid of started) {
        try {
            process.kill(pid, 'SIGKILL');
        } catch {
            // It ended, as it should have.
        }
    }
    rmSync(folder, {recursive: true, force: true, maxRetries: 5});
});

// A program that does what its first argument says.
const script = join(folder, 'program.js');
writeFileSync(script, `
import {spawn} from 'node:child_process';
import {getPriority} from 'node:os';
const [what, ...rest] = process.argv.slice(2);
const print = value => process.stdout.write(JSON.stringify(value) + '\\n');
const forever = () => setInterval(() => {}, 1000);
({
    lines() { print({n: 1}); process.stdout.write('\\n   \\n'); print({n: 2}); },
    args: () => print({args: [what, ...rest], asNode: process.env.ELECTRON_RUN_AS_NODE, noAsar: process.env.ELECTRON_NO_ASAR}),
    fail() { print({n: 1}); console.error('Mitoshi cannot check a computer with this yet'); process.exitCode = 2; },
    quiet() { process.exitCode = 3; },
    garbage() { process.stdout.write('Warning: not JSON\\n'); print({n: 2}); },
    flood() { for (let n = 0; n < 500; n++) print({n}); forever(); },
    priority: () => print({priority: getPriority()}),
    family() {
        const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: 'ignore'});
        print({pids: [process.pid, child.pid]});
        forever();
    },
})[what]();
`);
const command = nodeCommand(script);
const run = (args, options) => {
    const lines = [];
    const running = engineLines({...command, args: [...command.args, ...args]}, line => lines.push(line), options);
    return {...running, lines};
};

// Where nothing collects what an ended program leaves, as in a container without init,
// Linux still lists it. That is not running.
function hasEnded(pid) {
    try {
        return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).startsWith('Z');
    } catch {
        return false;
    }
}

function isRunning(pid) {
    try {
        process.kill(pid, 0);
        return !hasEnded(pid);
    } catch {
        return false;
    }
}

async function until(check, what) {
    for (let tries = 0; tries < 200; tries++) {
        if (check())
            return;
        await wait(50);
    }
    throw new Error(`Waited in vain for ${what}`);
}

test('the script runs with the Node.js inside Electron, and `.asar` files stay files', () => {
    assert.deepEqual(nodeCommand('/app/engine/main.js'), {
        file: process.execPath,
        args: ['/app/engine/main.js'],
        env: {ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1'},
    });
});

test('each line of JSON is handed over as it is, and empty lines are passed over', async () => {
    const {done, lines} = run(['lines']);
    await done;
    assert.deepEqual(lines, [{n: 1}, {n: 2}]);
});

test('arguments reach the engine as a list, never through a shell', async () => {
    const args = ['args', 'leftover:abc', '; touch x', '$(touch y)', '& echo z', '%PATH%', 'two words', '"', '*'];
    const {done, lines} = run(args);
    await done;
    assert.deepEqual(lines, [{args, asNode: '1', noAsar: '1'}]);
});

test('an engine that fails says why in its own words', async () => {
    const {done, lines} = run(['fail']);
    await assert.rejects(done, {message: 'Mitoshi cannot check a computer with this yet'});
    assert.deepEqual(lines, [{n: 1}]);
    await assert.rejects(run(['quiet']).done, {message: 'The engine stopped'});
});

test('a program that cannot be started is a failure, not a crash', async () => {
    const {done} = engineLines({file: join(folder, 'no-such-program'), args: []}, () => {});
    await assert.rejects(done, {code: 'ENOENT'});
});

test('a line that is not JSON fails the run, after the rest was read', async () => {
    const {done, lines} = run(['garbage']);
    await assert.rejects(done, SyntaxError);
    assert.deepEqual(lines, [{n: 2}]);
});

test('stopping ends the engine and what it started, and hands over nothing more', async () => {
    const {done, stop, lines} = run(['family']);
    await until(() => lines.length === 1, 'the engine to start');
    const [{pids}] = lines;
    started.push(...pids);
    assert.deepEqual(pids.map(isRunning), [true, true]);

    stop();
    await assert.rejects(done, {message: 'Stopped'});
    await until(() => !pids.some(isRunning), 'both to end');
    // A second time, and after the end, is harmless.
    stop();
});

test('after a stop nothing more is handed over, not even what was read already', async () => {
    const lines = [];
    const running = engineLines({...command, args: [...command.args, 'flood']}, line => {
        lines.push(line);
        running.stop();
    });
    await assert.rejects(running.done, {message: 'Stopped'});
    assert.deepEqual(lines, [{n: 0}]);
});

test('a background scan runs at low priority, and any other as usual', async () => {
    const usual = run(['priority']);
    const low = run(['priority'], {lowPriority: true});
    await Promise.all([usual.done, low.done]);
    // As usual is as whoever started it: a CI runner on Windows starts everything below normal.
    assert.deepEqual(usual.lines, [{priority: getPriority()}]);
    assert.deepEqual(low.lines, [{priority: constants.priority.PRIORITY_LOW}]);
});

test('the commands are the engine\'s, with ids and never anything else', async () => {
    const started = [];
    const engine = appEngine({file: 'node', args: ['main.js'], env: {A: '1'}}, (asked, onLine, options) => {
        started.push({...asked, options});
        return {done: Promise.resolve(), stop() {}, onLine};
    });

    engine.scan(false, () => {});
    engine.scan(true, () => {});
    engine.clean(['leftover:abc', 'cache:def'], () => {});
    assert.deepEqual(started, [
        {file: 'node', args: ['main.js', 'scan', '--each'], env: {A: '1'}, options: {lowPriority: false}},
        {file: 'node', args: ['main.js', 'scan', '--each'], env: {A: '1'}, options: {lowPriority: true}},
        {file: 'node', args: ['main.js', 'clean', '--each', 'leftover:abc', 'cache:def'], env: {A: '1'}, options: undefined},
    ]);
});

test('a scan can be stopped, a cleanup cannot', () => {
    const engine = appEngine(command, () => ({done: Promise.resolve(), stop() {}}));
    assert.deepEqual(Object.keys(engine.scan(false, () => {})).sort(), ['done', 'stop']);
    assert.deepEqual(Object.keys(engine.clean(['leftover:abc'], () => {})), ['done']);
});

test('programs and suggestions are one answer each', async () => {
    const answers = {programs: {cpu: [], memory: []}, suggest: {folders: [{path: '/home/me/code', checkouts: 2}]}};
    const engine = appEngine({file: 'node', args: []}, ({args}, onLine) => {
        if (answers[args[0]])
            onLine(answers[args[0]]);
        return {done: Promise.resolve(), stop() {}};
    });
    assert.deepEqual(await engine.programs().result, answers.programs);
    assert.deepEqual(await engine.suggest(), answers.suggest.folders);

    delete answers.programs;
    await assert.rejects(engine.programs().result, {message: 'The engine returned nothing'});
});
