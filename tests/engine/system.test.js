import {systemCleaner} from '../../extension/engine/cleaners.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {output} from '../../extension/engine/adapters/run.js';
import {systemTool} from '../../extension/engine/adapters/system.js';
import {clean} from '../../extension/engine/app/clean.js';
import {mayBePreselected} from '../../extension/engine/domain/finding.js';
import {disabledSnaps, HELPER_PATH, HELPER_POLICY, helperProblem, helperResults, isArchivedJournal, listed, NOT_INSTALLED}
    from '../../extension/engine/domain/system.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const DAY = 24 * 60 * 60;
const NOW = 1_800_000_000;

const LISTING = `Name      Version   Rev    Tracking       Publisher   Notes
core22    20250110  1748   latest/stable  canonical✓  base,disabled
core22    20250210  1802   latest/stable  canonical✓  base
firefox   135.0     5600   latest/stable  mozilla✓    disabled
firefox   136.0     5751   latest/stable  mozilla✓    -
snapd     2.67      x1     -              -           disabled,snapd
snapd     2.68      x2     -              -           snapd
off       1.0       7      latest/stable  someone     disabled
off       1.1       8      latest/stable  someone     disabled
--force   1.0       12     latest/stable  someone     disabled
--force   1.1       13     latest/stable  someone     -
bad       1.0       ../1   latest/stable  someone     disabled
bad       1.0       2      latest/stable  someone     -
`;

// `off` was turned off with `snap disable`: its current version is marked the same way.
test('old snap versions are those snap marks disabled of snaps in use, as snap names them', () => {
    assertEqual(disabledSnaps(LISTING), [
        {name: 'core22', revision: '1748'},
        {name: 'firefox', revision: '5600'},
        {name: 'snapd', revision: 'x1'},
    ]);
    assertEqual(disabledSnaps('Name  Version  Rev  Tracking  Publisher  Notes\n'), []);
    assertEqual(disabledSnaps(''), []);
});

test('only journal files journald has closed are archived', () => {
    assertEqual(['system@00061-ab.journal', 'user-1000@1b8f-0003-0006.journal', 'system@00062.journal~',
        'system.journal', 'user-1000.journal', 'system@x.journal.tmp', 'notes.txt'].map(isArchivedJournal),
    [true, true, true, false, false, false, false]);
});

const helper = {type: 'file', uid: 0, mode: 0o100755};
const installed = {helper, policy: true, pkexec: true};

test('the helper is only used when root alone can change it', () => {
    assertEqual(helperProblem(installed), null);
    assertEqual(helperProblem({...installed, helper: null}), NOT_INSTALLED);
    for (const unsafe of [{uid: 1000}, {mode: 0o100775}, {mode: 0o100757}, {mode: 0o100644}, {type: 'link'},
        {type: 'folder'}])
        assertEqual(/not safe to run/.test(helperProblem({...installed, helper: {...helper, ...unsafe}})), true);
    assertEqual(/partly installed/.test(helperProblem({...installed, policy: false})), true);
    assertEqual(/partly installed/.test(helperProblem({...installed, pkexec: false})), true);
});

test('what the helper did is read per action, and anything missing was not done', () => {
    const read = (status, stdout, stderr = '') => Object.fromEntries(
        helperResults(['snaps', 'logs', 'packages'], {status, stdout, stderr}));

    assertEqual(read(1, '{"action":"snaps","done":true}\nnot json\n' +
        '{"action":"logs","done":false,"reason":"journalctl could not delete the old entries"}\n' +
        '{"action":"rm","done":true}\n{"action":"snaps","done":false}\n'), {
        snaps: {done: true},
        logs: {done: false, reason: 'journalctl could not delete the old entries'},
        packages: {done: false, reason: 'the Mitoshi helper stopped before it was done'},
    });
    assertEqual(read(126, '{"action":"snaps","done":true}').snaps, {done: false, reason: 'the password was not given'});
    assertEqual(read(127, '').logs, {done: false, reason: 'pkexec did not let the Mitoshi helper run'});
    assertEqual(read(2, '', 'Usage: mitoshi-cleaner-helper snaps|logs|packages...\n').packages,
        {done: false, reason: 'Usage: mitoshi-cleaner-helper snaps|logs|packages...'});
});

test('names are listed as a sentence says them', () => {
    assertEqual([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(listed), ['', 'a', 'a and b', 'a, b and c']);
});

/** A stand-in for the system: what it holds, and the helper's runs. */
function fakeSystem({snaps = [], logs = [], packages = [], helperAt = installed} = {}) {
    const state = {snaps, logs, packages, helperAt, runs: [], answer: null};
    return {
        state,
        oldSnaps: () => state.snaps,
        archivedJournals: () => state.logs,
        packageFiles: () => state.packages,
        installed: () => state.helperAt,
        runHelper(actions) {
            state.runs.push(actions);
            if (state.answer)
                return state.answer(actions);
            for (const action of actions)
                state[action] = [];
            return {status: 0, stderr: '',
                stdout: actions.map(action => `{"action":"${action}","done":true}\n`).join('')};
        },
    };
}

const full = () => fakeSystem({
    snaps: [{name: 'core22', revision: '1748', sizeBytes: 70}, {name: 'firefox', revision: '5600', sizeBytes: 200}],
    logs: [
        {name: 'm/system@1.journal~', sizeBytes: 8, modified: NOW - 15 * DAY},
        {name: 'm/system@2.journal', sizeBytes: 16, modified: NOW - 20 * DAY},
        {name: 'm/system@3.journal', sizeBytes: 32, modified: NOW - 3 * DAY},
    ],
    packages: [{name: 'tool_1.0_amd64.deb', sizeBytes: 4}],
});
const cleaner = system => systemCleaner({system, now: () => NOW});
const shown = finding => [finding.label, finding.kind, finding.sizeBytes, finding.blockers];

test('each kind of system file is one item, with only logs older than 2 weeks', () => {
    const {findings, errors} = cleaner(full()).scan();

    assertEqual(errors, []);
    assertEqual(findings.map(shown), [
        ['Old snap versions (2)', 'permanent', 270, []],
        ['System logs older than 2 weeks', 'permanent', 24, []],
        ['Downloaded package files (1)', 'rebuildable', 4, []],
    ]);
    assertEqual(findings[0].effect, 'Removes the earlier versions snap keeps of core22 and firefox. ' +
        'You can no longer go back to them.');
    assertEqual(findings.map(finding => finding.details.action), ['snaps', 'logs', 'packages']);
    // Ticking it would bring up a password prompt the user did not ask for.
    assertEqual(findings.map(mayBePreselected), [false, false, false]);
});

test('nothing old is nothing listed, and one part failing hides no other', () => {
    assertEqual(cleaner(fakeSystem({logs: [{name: 'm/system@3.journal', sizeBytes: 32, modified: NOW - DAY}]}))
        .scan(), {findings: [], errors: []});

    const system = full();
    system.oldSnaps = () => {
        throw new Error('snap could not list the installed versions: cannot communicate with server');
    };
    const {findings, errors} = cleaner(system).scan();
    assertEqual([findings.map(finding => finding.details.action), errors],
        [['logs', 'packages'], ['snap could not list the installed versions: cannot communicate with server']]);
});

test('without the helper the items are locked and say where to get it', () => {
    const system = full();
    system.state.helperAt = {...installed, helper: null};
    const {findings} = cleaner(system).scan();

    assertEqual(findings.map(finding => [finding.blockers, finding.details.setup]), Array(3).fill(
        [[NOT_INSTALLED], 'https://github.com/TomashGombosh/mitoshi/releases/latest']));

    system.state.helperAt = {...installed, helper: {...helper, uid: 1000}};
    const unsafe = cleaner(system).scan().findings[0];
    // Installing it again would not help: someone changed it.
    assertEqual([/not safe/.test(unsafe.blockers[0]), unsafe.details.setup], [true, undefined]);
});

test('all ticked system files are removed in one run of the helper', async () => {
    const system = full();
    const ids = cleaner(system).scan().findings.map(finding => finding.id);

    const report = await clean([cleaner(system)], ids);

    assertEqual(system.state.runs, [['snaps', 'logs', 'packages']]);
    assertEqual(report.removed.map(item => [item.label, item.freedBytes]), [
        ['Old snap versions (2)', 270], ['System logs older than 2 weeks', 24], ['Downloaded package files (1)', 4]]);
    assertEqual([report.skipped, report.freedBytes], [[], 298]);
});

test('a refused password skips every item and asks only once', async () => {
    const system = full();
    const ids = cleaner(system).scan().findings.map(finding => finding.id);
    system.state.answer = () => ({status: 126, stdout: '', stderr: ''});

    const report = await clean([cleaner(system)], ids);

    assertEqual(system.state.runs.length, 1);
    assertEqual(report.skipped.map(item => item.reason), Array(3).fill('the password was not given'));
    assertEqual(report.freedBytes, 0);
});

test('a part the helper could not do is skipped, with what it freed', async () => {
    const system = full();
    const ids = cleaner(system).scan().findings.map(finding => finding.id);
    system.state.answer = () => {
        system.state.snaps = [system.state.snaps[1]];
        system.state.packages = [];
        return {status: 1, stderr: '', stdout: '{"action":"snaps","done":false,' +
            '"reason":"snap could not remove every old version"}\n{"action":"packages","done":true}\n'};
    };

    const report = await clean([cleaner(system)], [ids[0], ids[2]]);

    assertEqual(system.state.runs, [['snaps', 'packages']]);
    assertEqual(report.skipped, [{id: ids[0], label: 'Old snap versions (2)',
        reason: 'snap could not remove every old version', freedBytes: 70}]);
    assertEqual(report.removed.map(item => [item.label, item.freedBytes]), [['Downloaded package files (1)', 4]]);
});

test('an item that changed or is locked never reaches the helper', async () => {
    const system = full();
    const [snaps, logs] = cleaner(system).scan().findings;
    // A new old version since the scan: the user did not see it.
    system.state.snaps = [...system.state.snaps, {name: 'gnome', revision: '9', sizeBytes: 500}];
    let report = await clean([cleaner(system)], [snaps.id]);
    assertEqual([system.state.runs, report.skipped.map(item => item.reason)],
        [[], ['not found: it changed or was removed since the scan']]);

    system.state.helperAt = {...installed, helper: null};
    report = await clean([cleaner(system)], [logs.id]);
    assertEqual([system.state.runs, report.skipped.map(item => item.reason)], [[], [NOT_INSTALLED]]);
});

test('the cleaner checks again itself before it runs the helper', () => {
    const system = full();
    const [snaps, logs] = cleaner(system).scan().findings;
    system.state.snaps = [...system.state.snaps, {name: 'gnome', revision: '9', sizeBytes: 500}];

    let results = cleaner(system).removeTogether([snaps, logs]);
    assertEqual([system.state.runs, results.get(snaps.id)], [[['logs']], {removed: false,
        reason: 'changed since it was checked'}]);

    system.state.helperAt = {...installed, helper: null};
    results = cleaner(system).removeTogether([cleaner(system).scan().findings[0]]);
    assertEqual([system.state.runs.length, [...results.values()]], [1, [{removed: false, reason: NOT_INSTALLED}]]);
});

test('the system is read from folders, and the helper as it is, never through a link', () => withFolder(root => {
    write(`${root}/var/log/journal/abc/system@1.journal~`, 'x');
    write(`${root}/var/log/journal/abc/system.journal`, 'x');
    write(`${root}/var/log/journal/notes`, 'x');
    write(`${root}/var/cache/apt/archives/tool_1.0_amd64.deb`, 'x');
    write(`${root}/var/cache/apt/archives/lock`, '');
    write(`${root}/var/cache/apt/archives/partial/half.deb`, 'x');
    const tool = systemTool({root, helper: `${root}${HELPER_PATH}`, policy: `${root}${HELPER_POLICY}`});

    assertEqual(tool.archivedJournals().map(file => [file.name, file.sizeBytes > 0]), [['abc/system@1.journal~', true]]);
    assertEqual(tool.packageFiles().map(file => file.name), ['tool_1.0_amd64.deb']);
    assertEqual(tool.installed().helper, null);

    write(`${root}/usr/libexec/real-helper`, '#!/bin/sh\n');
    output(['chmod', '755', `${root}/usr/libexec/real-helper`]);
    Gio.File.new_for_path(`${root}${HELPER_PATH}`).make_symbolic_link(`${root}/usr/libexec/real-helper`, null);
    assertEqual(tool.installed().helper.type, 'link');

    output(['mv', `${root}/usr/libexec/real-helper`, `${root}${HELPER_PATH}`]);
    write(`${root}${HELPER_POLICY}`, '<policyconfig/>');
    const {helper: found, policy} = tool.installed();
    assertEqual([found.type, found.mode & 0o777, found.uid === new Gio.Credentials().get_unix_user(), policy],
        ['file', 0o755, true, true]);
}));

test('what is run as root does not move with the folder that is listed', () => withFolder(root => {
    // Everything a stand-in helper would need, where the variable points.
    write(`${root}${HELPER_PATH}`, '#!/bin/sh\n');
    output(['chmod', '755', `${root}${HELPER_PATH}`]);
    write(`${root}${HELPER_POLICY}`, '<policyconfig/>');
    write(`${root}/var/cache/apt/archives/tool_1.0_amd64.deb`, 'x');
    const started = [];
    const answer = {status: 126, stdout: '', stderr: ''};
    const tool = systemTool({root, run: argv => {
        started.push(argv);
        return answer;
    }});

    assertEqual(tool.packageFiles().length, 1);
    assertEqual(tool.installed(), systemTool().installed());
    assertEqual([tool.runHelper(['logs']), started], [answer, [['pkexec', '/usr/libexec/mitoshi-cleaner-helper', 'logs']]]);
}));

test('the size of an old snap version is its file\'s', () => withFolder(root => {
    write(`${root}/bin/snap`, `#!/bin/sh\nprintf '%s\\n' '${LISTING.split('\n').slice(0, 3).join("' '")}'\n`);
    output(['chmod', '755', `${root}/bin/snap`]);
    write(`${root}/var/lib/snapd/snaps/core22_1748.snap`, 'x'.repeat(5000));
    const tool = systemTool({root});
    const path = GLib.getenv('PATH');
    GLib.setenv('PATH', `${root}/bin:${path}`, true);
    try {
        assertEqual(tool.oldSnaps().map(({name, revision, sizeBytes}) => [name, revision, sizeBytes >= 5000]),
            [['core22', '1748', true]]);
    } finally {
        GLib.setenv('PATH', path, true);
    }
}));
