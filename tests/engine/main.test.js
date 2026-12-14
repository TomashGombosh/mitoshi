import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {run} from '../../extension/engine/adapters/run.js';
import {fakePodman, withFolder, withProcess, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const [main] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/main.js', GLib.UriFlags.NONE));

// The engine gets a home folder of its own, an empty system and a stand-in
// Podman and snap, so the test never looks at, let alone cleans, the user's files.
function runEngineWith(home, {variables = {}, cwd} = {}, ...args) {
    fakePodman(`${home}/bin`);
    write(`${home}/bin/snap`, '#!/bin/sh\necho "Name  Version  Rev  Tracking  Publisher  Notes"\n');
    run(['chmod', '755', `${home}/bin/snap`]);
    const {status, stdout, stderr} = run(['gjs', '-m', main, ...args], {cwd, env: {
        MITOSHI_SYSTEM_ROOT: `${home}/system`,
        HOME: home,
        XDG_CONFIG_HOME: `${home}/.config`,
        XDG_DATA_HOME: `${home}/.local/share`,
        PATH: `${home}/bin:${GLib.getenv('PATH')}`,
        ...variables,
    }});
    return {succeeded: status === 0, stdout: stdout.trim(), stderr: stderr.trim()};
}

const runEngine = (home, ...args) => runEngineWith(home, {}, ...args);
const ownId = () => String(new Gio.Credentials().get_unix_pid());

const noFolders = ['worktrees', 'leftovers'].map(cleaner => ({cleaner, message: 'No project folders are chosen yet'}));

test('the engine prints a scan report as JSON', () => withFolder(home => {
    const result = runEngine(home, 'scan');

    assertEqual(result.succeeded, true);
    assertEqual(JSON.parse(result.stdout), {findings: [], errors: noFolders});
}));

test('the engine cleans what its own scan found', () => withFolder(home => {
    write(`${home}/.npm/_cacache/content`, 'x');
    write(`${home}/.local/share/Trash/files/old.txt`, 'x');
    write(`${home}/.local/share/Trash/info/old.txt.trashinfo`, '[Trash Info]');
    const {findings} = JSON.parse(runEngine(home, 'scan').stdout);
    assertEqual(findings.map(finding => finding.label), ['npm cache', 'Trash (1 item)']);

    const report = JSON.parse(runEngine(home, 'clean', ...findings.map(finding => finding.id)).stdout);

    assertEqual([report.removed.length, report.skipped, report.errors], [2, [], []]);
    assertEqual(JSON.parse(runEngine(home, 'scan').stdout).findings, []);
}));

test('the engine sees that a running program holds a cache open', () => withFolder(async home => {
    write(`${home}/.npm/_cacache/content`, 'x');

    await withProcess(['sleep', '60'], {stdin: `${home}/.npm/_cacache/content`}, () =>
        assertEqual(JSON.parse(runEngine(home, 'scan').stdout).findings[0].blockers, ['in use']));
}));

test('the engine suggests folders that hold checkouts', () => withFolder(home => {
    GLib.mkdir_with_parents(`${home}/code/app/.git`, 0o755);
    GLib.mkdir_with_parents(`${home}/Documents/notes/.git`, 0o755);

    assertEqual(JSON.parse(runEngine(home, 'suggest').stdout), {folders: [
        {path: `${home}/code`, checkouts: 1},
        {path: `${home}/Documents/notes`, checkouts: 1},
    ]});
}));

test('one kind of item can be scanned alone', () => withFolder(home => {
    write(`${home}/.npm/_cacache/content`, 'x');
    write(`${home}/.local/share/Trash/files/old.txt`, 'x');
    write(`${home}/.local/share/Trash/info/old.txt.trashinfo`, '[Trash Info]');

    const report = JSON.parse(runEngine(home, 'scan', 'cache').stdout);

    assertEqual([report.findings.map(finding => finding.label), report.errors], [['npm cache'], []]);
}));

const lines = text => text.split('\n').filter(Boolean).map(entry => JSON.parse(entry));

test('a scan can print each check as it finishes', () => withFolder(home => {
    write(`${home}/.npm/_cacache/content`, 'x');

    const checks = lines(runEngine(home, 'scan', '--each').stdout);

    assertEqual(checks.map(check => check.check).sort(), ['Podman images', 'Podman volumes', 'Trash', 'caches',
        'emulators', 'large folders', 'leftovers', 'system files', 'worktrees']);
    const caches = checks.find(check => check.check === 'caches');
    assertEqual([caches.findings.map(finding => finding.label), caches.errors], [['npm cache'], []]);
    assertEqual(checks.find(check => check.check === 'worktrees').errors,
        [{cleaner: 'worktrees', message: 'No project folders are chosen yet'}]);
}));

test('cleaning can print each item before and after', () => withFolder(home => {
    write(`${home}/.npm/_cacache/content`, 'x');
    const [cache] = JSON.parse(runEngine(home, 'scan', 'cache').stdout).findings;
    const gone = `cache:${'0'.repeat(64)}`;

    const events = lines(runEngine(home, 'clean', '--each', cache.id, gone).stdout);

    assertEqual(events.map(({event, label}) => [event, label ?? null]), [
        ['checking', null], ['removing', 'npm cache'], ['removed', 'npm cache'], ['skipped', null], ['done', null]]);
    assertEqual([events[1].index, events[1].total], [0, 2]);
    assertEqual([events.at(-1).removed.length, events.at(-1).skipped.length], [1, 1]);
    assertEqual(GLib.file_test(`${home}/.npm/_cacache`, GLib.FileTest.EXISTS), false);
}));

test('programs started by Mitoshi never count as using a folder', () => withFolder(async home => {
    write(`${home}/.npm/_cacache/content`, 'x');
    const blockers = variables =>
        JSON.parse(runEngineWith(home, {variables}, 'scan', 'cache').stdout).findings[0].blockers;
    const test = ownId();

    await withProcess(['sleep', '60'], {cwd: `${home}/.npm/_cacache`}, () => {
        // This test starts the engine, as an engine scanning in parallel does.
        assertEqual(blockers({MITOSHI_ENGINE_PID: test}), []);
        assertEqual(blockers({}), ['in use']);
        // Believed only from the engine's own parent.
        assertEqual(blockers({MITOSHI_ENGINE_PID: '1'}), ['in use']);
    });
}));

test('the engines of a parallel scan do not count each other as using a folder', () => withFolder(home => {
    write(`${home}/.npm/_cacache/content`, 'x');

    // The engine that starts the others works inside the cache for as long as they run.
    const report = JSON.parse(runEngineWith(home, {cwd: `${home}/.npm/_cacache`}, 'scan').stdout);

    assertEqual(report.findings.find(finding => finding.label === 'npm cache').blockers, []);
}));

test('the engine lists the programs using the most processor and memory', () => withFolder(async home => {
    // Busy for the whole second the engine measures, with half a gigabyte of its own.
    const busy = ['gjs', '-c', "const block = new Uint8Array(512 * 1024 * 1024).fill(1); " +
        "for (;;) block[Math.floor(Math.random() * block.length)]++;"];

    await withProcess(busy, {}, () => {
        GLib.usleep(1500000);
        const {cpu, memory} = JSON.parse(runEngine(home, 'programs').stdout);

        const gjs = cpu.find(program => program.name === 'gjs');
        assertEqual([cpu.length <= 5, memory.length <= 5], [true, true]);
        assertEqual(gjs.percent > 100 / 2 / GLib.get_num_processors(), true);
        assertEqual(memory.find(program => program.name === 'gjs').bytes >= 512 * 1024 * 1024, true);
    });
}));

test('the engine reports an id it does not know', () => withFolder(home => {
    const id = `worktree:${'0'.repeat(64)}`;
    const result = runEngine(home, 'clean', id);
    assertEqual(result.succeeded, true);
    const report = JSON.parse(result.stdout);
    assertEqual(report.removed, []);
    assertEqual(report.skipped, [{id, reason: 'not found: it changed or was removed since the scan'}]);
}));

test('the engine refuses unknown commands and path arguments', () => withFolder(home => {
    for (const args of [[], ['erase'], ['scan', '/tmp'], ['scan', 'nothing'], ['scan', 'cache', 'trash'], ['programs', 'all'], ['scan', 'cache', '--each'], ['clean', '--each'],
        ['clean'], ['clean', '/tmp'], ['clean', 'worktree:/tmp']]) {
        const result = runEngine(home, ...args);
        assertEqual(result.succeeded, false);
        assertEqual(result.stdout, '');
        assertEqual(result.stderr, 'Usage: gjs -m main.js scan [kind | --each] | clean [--each] <id>... | suggest | programs');
    }
}));
