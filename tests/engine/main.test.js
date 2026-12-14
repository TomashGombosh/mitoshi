import GLib from 'gi://GLib';

import {output, run} from '../../extension/engine/adapters/run.js';
import {assertEqual, test} from '../harness.js';

const [main] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/main.js', GLib.UriFlags.NONE));

// An empty config folder, so the test never scans the user's own projects.
function runEngine(...args) {
    const home = GLib.Dir.make_tmp('mitoshi-main-XXXXXX');
    try {
        const {status, stdout, stderr} = run(['env', `XDG_CONFIG_HOME=${home}`, 'gjs', '-m', main, ...args]);
        return {succeeded: status === 0, stdout: stdout.trim(), stderr: stderr.trim()};
    } finally {
        output(['rm', '-rf', '--', home]);
    }
}

test('the engine prints a scan report as JSON', () => {
    const result = runEngine('scan');
    assertEqual(result.succeeded, true);
    assertEqual(JSON.parse(result.stdout), {
        findings: [],
        errors: ['worktrees', 'leftovers']
            .map(cleaner => ({cleaner, message: 'No project folders are chosen yet'})),
    });
});

test('the engine reports an id it does not know', () => {
    const id = `worktree:${'0'.repeat(64)}`;
    const result = runEngine('clean', id);
    assertEqual(result.succeeded, true);
    const report = JSON.parse(result.stdout);
    assertEqual(report.removed, []);
    assertEqual(report.skipped, [{id, reason: 'not found: it changed or was removed since the scan'}]);
});

test('the engine refuses unknown commands and path arguments', () => {
    for (const args of [[], ['erase'], ['scan', '/tmp'], ['clean'], ['clean', '/tmp'], ['clean', 'worktree:/tmp']]) {
        const result = runEngine(...args);
        assertEqual(result.succeeded, false);
        assertEqual(result.stdout, '');
        assertEqual(result.stderr, 'Usage: gjs -m main.js scan | clean <id>...');
    }
});
