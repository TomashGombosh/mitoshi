import GLib from 'gi://GLib';

import {run} from '../../extension/engine/adapters/run.js';
import {fakePodman, withFolder, withProcess, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const [main] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/main.js', GLib.UriFlags.NONE));

// The engine gets a home folder of its own and a stand-in Podman, so the test
// never looks at, let alone cleans, the user's files.
function runEngine(home, ...args) {
    fakePodman(`${home}/bin`);
    const {status, stdout, stderr} = run(['env', `HOME=${home}`, `XDG_CONFIG_HOME=${home}/.config`,
        `XDG_DATA_HOME=${home}/.local/share`, `PATH=${home}/bin:${GLib.getenv('PATH')}`,
        'gjs', '-m', main, ...args]);
    return {succeeded: status === 0, stdout: stdout.trim(), stderr: stderr.trim()};
}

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

test('the engine reports an id it does not know', () => withFolder(home => {
    const id = `worktree:${'0'.repeat(64)}`;
    const result = runEngine(home, 'clean', id);
    assertEqual(result.succeeded, true);
    const report = JSON.parse(result.stdout);
    assertEqual(report.removed, []);
    assertEqual(report.skipped, [{id, reason: 'not found: it changed or was removed since the scan'}]);
}));

test('the engine refuses unknown commands and path arguments', () => withFolder(home => {
    for (const args of [[], ['erase'], ['scan', '/tmp'], ['clean'], ['clean', '/tmp'], ['clean', 'worktree:/tmp']]) {
        const result = runEngine(home, ...args);
        assertEqual(result.succeeded, false);
        assertEqual(result.stdout, '');
        assertEqual(result.stderr, 'Usage: gjs -m main.js scan | clean <id>... | suggest');
    }
}));
