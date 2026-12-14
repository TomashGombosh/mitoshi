import GLib from 'gi://GLib';

import {assertEqual, test} from '../harness.js';

const [main] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/main.js', GLib.UriFlags.NONE));

function runEngine(...args) {
    const [, stdout, stderr, status] = GLib.spawn_sync(
        null, ['gjs', '-m', main, ...args], null, GLib.SpawnFlags.SEARCH_PATH, null);
    const decode = bytes => new TextDecoder().decode(bytes).trim();
    let succeeded = true;
    try {
        GLib.spawn_check_wait_status(status);
    } catch {
        succeeded = false;
    }
    return {succeeded, stdout: decode(stdout), stderr: decode(stderr)};
}

test('the engine prints a scan report as JSON', () => {
    const result = runEngine('scan');
    assertEqual(result.succeeded, true);
    assertEqual(JSON.parse(result.stdout), {findings: [], errors: []});
});

test('the engine refuses unknown commands and path arguments', () => {
    for (const args of [[], ['erase'], ['scan', '/tmp']]) {
        const result = runEngine(...args);
        assertEqual(result.succeeded, false);
        assertEqual(result.stdout, '');
        assertEqual(result.stderr, 'Usage: gjs -m main.js scan');
    }
});
