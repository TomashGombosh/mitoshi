import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {pullRequests} from '../../extension/engine/adapters/github.js';
import {inParallel, scanEach} from '../../extension/engine/adapters/parallel.js';
import {processPaths} from '../../extension/engine/adapters/processes.js';
import {output, runAll} from '../../extension/engine/adapters/run.js';
import {scan} from '../../extension/engine/app/scan.js';
import {startedBy} from '../../extension/engine/domain/processes.js';
import {withFolder, withProcess, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

function timed(action) {
    const begin = GLib.get_monotonic_time();
    const result = action();
    return {result, seconds: (GLib.get_monotonic_time() - begin) / 1000000};
}

test('commands run at the same time and answer in their own order', () => {
    const commands = [1, 0.5, 0].map(wait => ({argv: ['sh', '-c', `sleep ${wait}; echo ${wait}`]}));

    const together = timed(() => runAll(commands));
    const oneByOne = timed(() => runAll(commands, {limit: 1}));

    assertEqual(together.result.map(answer => answer.stdout.trim()), ['1', '0.5', '0']);
    assertEqual([together.seconds < 1.4, oneByOne.seconds >= 1.5], [true, true]);
});

test('GitHub is asked about every repository at once', () => withFolder(root => {
    write(`${root}/bin/gh`, `#!/bin/sh
sleep 1
[ "$(basename "$PWD")" = signed-out ] && exit 1
printf '[{"headRefName": "%s"}]' "$(basename "$PWD")"
`);
    output(['chmod', '755', `${root}/bin/gh`]);
    const names = ['a', 'b', 'signed-out', 'c'];
    names.forEach(name => GLib.mkdir_with_parents(`${root}/${name}`, 0o755));
    const path = GLib.getenv('PATH');
    GLib.setenv('PATH', `${root}/bin:${path}`, true);
    try {
        const {result, seconds} = timed(() => pullRequests(names.map(name => `${root}/${name}`)));

        assertEqual(result.map(answer => answer?.[0].headRefName ?? null), ['a', 'b', null, 'c']);
        assertEqual(seconds < 2.5, true);
    } finally {
        GLib.setenv('PATH', path, true);
    }
}));

test('cleaners scan at the same time, and one that fails is reported', async () => {
    const scripts = {
        one: 'sleep 1; echo \'{"findings": [{"id": "one:1"}], "errors": []}\'',
        two: 'sleep 1; echo \'{"findings": [], "errors": [{"cleaner": "two", "message": "partly"}]}\'',
        broken: 'echo "it broke" >&2; exit 3',
        garbled: 'echo "not a report"',
    };
    const cleaners = Object.keys(scripts).map(prefix => ({name: prefix, prefix}));

    const begin = GLib.get_monotonic_time();
    const report = await scan(inParallel(cleaners, kind => ({argv: ['sh', '-c', scripts[kind]]})));

    assertEqual((GLib.get_monotonic_time() - begin) / 1000000 < 1.8, true);
    assertEqual(report.findings, [{id: 'one:1'}]);
    assertEqual(report.errors.map(error => error.cleaner), ['two', 'broken', 'garbled']);
    assertEqual(report.errors.slice(0, 2).map(error => error.message), ['partly', 'it broke']);
});

test('a process counts as started by the engine through any number of others', () => {
    const parents = new Map([[10, 1], [20, 10], [30, 20], [40, 1], [50, 60], [60, 50]]);

    assertEqual([10, 20, 30, 40, 50].map(pid => startedBy(pid, 10, parents)), [true, true, true, false, false]);
});

test('what the engine started never counts as using a folder', () => withFolder(async root => {
    const own = new Gio.Credentials().get_unix_pid();

    await withProcess(['sleep', '60'], {cwd: root}, () => {
        assertEqual(processPaths().includes(root), true);
        assertEqual(processPaths(own).includes(root), false);
    });
}));

test('each scan is reported as soon as it is done, failures included', () => {
    const scripts = {
        slow: 'sleep 1; echo \'{"findings": [{"id": "slow:1"}], "errors": []}\'',
        quick: 'echo \'{"findings": [], "errors": [{"message": "partly"}]}\'',
        middle: 'sleep 0.4; echo "it broke" >&2; exit 3',
    };
    const cleaners = Object.keys(scripts).map(prefix => ({name: prefix, prefix}));
    const begin = GLib.get_monotonic_time();
    const reports = [];

    scanEach(cleaners, kind => ({argv: ['sh', '-c', scripts[kind]]}), (name, report) =>
        reports.push([name, report, Math.round((GLib.get_monotonic_time() - begin) / 100000) / 10]));

    assertEqual(reports.map(([name, report]) => [name, report]), [
        ['quick', {findings: [], errors: ['partly']}],
        ['middle', {findings: [], errors: ['it broke']}],
        ['slow', {findings: [{id: 'slow:1'}], errors: []}],
    ]);
    // The quick one did not wait for the slow one.
    assertEqual([reports[0][2] < 0.4, reports[2][2] < 1.8], [true, true]);
});

test('a scan that cannot be reported stops the others being waited for', async () => {
    const cleaners = [{name: 'a', prefix: 'a'}, {name: 'b', prefix: 'b'}];
    let thrown = null;
    try {
        scanEach(cleaners, () => ({argv: ['sh', '-c', 'echo \'{"findings": [], "errors": []}\'']}), () => {
            throw new Error('cannot print');
        });
    } catch (error) {
        thrown = error.message;
    }
    assertEqual(thrown, 'cannot print');
});
