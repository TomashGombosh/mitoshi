import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {output, run} from '../../extension/engine/adapters/run.js';
import {disabledSnaps, HELPER_PATH, HELPER_POLICY, helperResults} from '../../extension/engine/domain/system.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

// These tests never run anything as root: the helper's actions run with
// stand-ins for snap, journalctl and apt-get, and `main` is only run to see
// it refuse.
const [helperFolder] = GLib.filename_from_uri(GLib.uri_resolve_relative(import.meta.url, '../../helper/',
    GLib.UriFlags.NONE));
const helper = `${helperFolder}mitoshi-cleaner-helper`;
const asRoot = new Gio.Credentials().get_unix_user() === 0;

// Records each call, and fails the ones the test lists in `refuse`.
const STAND_IN = `#!/bin/sh
here=$(dirname "$0")
echo "\${0##*/} $*" >> "$here/calls"
if [ "$1" = list ]; then cat "$here/listing"; exit 0; fi
grep -qxF -- "\${0##*/} $*" "$here/refuse" 2>/dev/null && exit 1
exit 0
`;

const LISTING = `Name      Version   Rev    Tracking       Publisher   Notes
core22    20250110  1748   latest/stable  canonical✓  base,disabled
core22    20250210  1802   latest/stable  canonical✓  base
firefox   135.0     5600   latest/stable  mozilla✓    disabled
firefox   136.0     5751   latest/stable  mozilla✓    -
snapd     2.67      x1     -              -           disabled,snapd
snapd     2.68      x2     -              -           snapd
off-one   1.0       7      latest/stable  someone     disabled
off-two   1.0       8      latest/stable  someone     disabled
off-two   1.1       9      latest/stable  someone     disabled
`;

/**
 * Runs the helper's actions, never `main`, where the only programs are the
 * stand-ins and the few tools they and the helper use: the real snap,
 * journalctl and apt-get cannot be reached.
 */
function actions(root, programs, ...names) {
    GLib.mkdir_with_parents(`${root}/bin`, 0o755);
    for (const program of programs) {
        write(`${root}/bin/${program}`, STAND_IN);
        output(['chmod', '755', `${root}/bin/${program}`]);
    }
    for (const tool of ['awk', 'cat', 'dirname', 'grep'])
        Gio.File.new_for_path(`${root}/bin/${tool}`).make_symbolic_link(GLib.find_program_in_path(tool), null);
    // Read under another name than its own, so it does not run `main`.
    const result = run(['sh', '-c', '. "$HELPER"; PATH="$BIN"; run_actions "$@"', 'test', ...names],
        {env: {HELPER: helper, BIN: `${root}/bin`}});
    const calls = GLib.file_test(`${root}/bin/calls`, GLib.FileTest.EXISTS)
        ? output(['cat', `${root}/bin/calls`]).trim().split('\n') : [];
    return {...result, lines: result.stdout.trim().split('\n').map(line => JSON.parse(line)), calls};
}

test('the helper removes each old snap version, then old logs and downloaded packages', () => withFolder(root => {
    write(`${root}/bin/listing`, LISTING);

    const {status, lines, calls} = actions(root, ['snap', 'journalctl', 'apt-get'], 'snaps', 'logs', 'packages');

    assertEqual(calls, ['snap list --all', 'snap remove core22 --revision=1748', 'snap remove firefox --revision=5600',
        'snap remove snapd --revision=x1', 'journalctl --vacuum-time=2weeks', 'apt-get clean']);
    assertEqual([status, lines], [0, [{action: 'snaps', done: true}, {action: 'logs', done: true},
        {action: 'packages', done: true}]]);
}));

test('the helper does only the actions asked for, in their order', () => withFolder(root => {
    const {lines, calls} = actions(root, ['snap', 'journalctl', 'apt-get'], 'packages', 'logs');

    assertEqual([calls, lines.map(line => line.action)],
        [['apt-get clean', 'journalctl --vacuum-time=2weeks'], ['packages', 'logs']]);
}));

test('a failure is reported, and the other actions still run', () => withFolder(root => {
    write(`${root}/bin/listing`, LISTING);
    write(`${root}/bin/refuse`, 'snap remove firefox --revision=5600\napt-get clean\n');

    const result = actions(root, ['snap', 'journalctl', 'apt-get'], 'snaps', 'logs', 'packages');

    assertEqual(result.calls.length, 6);
    assertEqual([result.status, result.lines], [1, [
        {action: 'snaps', done: false, reason: 'snap could not remove every old version'},
        {action: 'logs', done: true},
        {action: 'packages', done: false,
            reason: 'apt-get could not empty its cache, maybe because packages are being installed'},
    ]]);
    // What the engine makes of it.
    assertEqual(Object.fromEntries(helperResults(['snaps', 'logs', 'packages'], result)), {
        snaps: {done: false, reason: 'snap could not remove every old version'},
        logs: {done: true},
        packages: {done: false,
            reason: 'apt-get could not empty its cache, maybe because packages are being installed'},
    });
}));

test('only names and revisions as snap prints them are passed to snap', () => withFolder(root => {
    write(`${root}/bin/listing`, `Name  Version  Rev  Tracking  Publisher  Notes
--purge  1.0  12  latest/stable  someone  disabled
Tool  1.0  13  latest/stable  someone  disabled
ok  1.0  ../7  latest/stable  someone  disabled
good  1.0  14  latest/stable  someone  disabled
${['--purge', 'Tool', 'ok', 'good'].map(name => `${name}  1.1  20  latest/stable  someone  -`).join('\n')}
`);

    const {lines, calls} = actions(root, ['snap'], 'snaps');

    assertEqual(calls, ['snap list --all', 'snap remove good --revision=14']);
    assertEqual(lines, [{action: 'snaps', done: false, reason: 'snap could not remove every old version'}]);
}));

test('the engine lists exactly the snap versions the helper removes', () => withFolder(root => {
    write(`${root}/bin/listing`, LISTING);
    const removed = actions(root, ['snap'], 'snaps').calls.slice(1);

    assertEqual(disabledSnaps(LISTING).map(({name, revision}) => `snap remove ${name} --revision=${revision}`), removed);
    // Turned off with `snap disable`: removing its only version would remove the snap.
    assertEqual(removed.filter(call => call.includes('off-')), []);
}));

test('a snap that is only turned off is nothing to remove', () => withFolder(root => {
    write(`${root}/bin/listing`, `Name  Version  Rev  Tracking  Publisher  Notes
off  1.0  7  latest/stable  someone  disabled
`);

    const {status, lines, calls} = actions(root, ['snap'], 'snaps');

    assertEqual([status, lines, calls], [0, [{action: 'snaps', done: true}], ['snap list --all']]);
}));

test('a program that is not installed is said so', () => withFolder(root => {
    const {status, lines} = actions(root, [], 'snaps', 'logs', 'packages');

    assertEqual([status, lines.map(line => line.reason)], [1,
        ['snap is not installed', 'journalctl is not installed', 'apt-get is not installed']]);
}));

test('the helper accepts only action names, each once, before anything else', () => {
    for (const args of [[], ['clean'], ['logs', '--force'], ['logs', 'logs'], ['/etc'], ['logs packages']]) {
        const {status, stdout, stderr} = run(['sh', helper, ...args]);
        assertEqual([args, status, stdout, stderr.trim()],
            [args, 2, '', 'Usage: mitoshi-cleaner-helper snaps|logs|packages...']);
    }
});

test('the helper refuses to run as anyone but root', () => {
    // As root it would clean this computer: that is for the package test.
    if (asRoot)
        return;
    const {status, stdout, stderr} = run([helper, 'logs']);
    assertEqual([status, stdout, stderr.trim()], [3, '', 'mitoshi-cleaner-helper must run as root, through pkexec']);
});

test('the permission asks for an administrator\'s password every time, for the helper alone', () => {
    const policy = output(['cat', `${helperFolder}io.github.tomashgombosh.mitoshi-cleaner.helper.policy`]);
    const value = tag => policy.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))[1];

    assertEqual(['allow_any', 'allow_inactive', 'allow_active'].map(value), ['no', 'no', 'auth_admin']);
    assertEqual(policy.match(/<annotate key="org.freedesktop.policykit.exec.path">([^<]*)</)[1], HELPER_PATH);
    assertEqual(policy.match(/<action id="([^"]*)"/)[1], HELPER_POLICY.match(/actions\/(.*)\.policy$/)[1]);
});

test('the package installs the helper and its permission, owned by root', () => withFolder(root => {
    const built = run([`${helperFolder}build-deb.sh`, '1.2.3', root]);
    assertEqual([built.status, built.stdout.trim()], [0, `${root}/mitoshi-cleaner-helper_1.2.3_all.deb`]);
    const deb = built.stdout.trim();

    const files = output(['dpkg-deb', '--contents', deb]).trim().split('\n')
        .map(line => line.split(/\s+/))
        .filter(([mode]) => !mode.startsWith('d'))
        .map(([mode, owner, , , , path]) => [mode, owner, path]);
    assertEqual(files, [
        ['-rwxr-xr-x', 'root/root', `.${HELPER_PATH}`],
        ['-rw-r--r--', 'root/root', './usr/share/doc/mitoshi-cleaner-helper/copyright'],
        ['-rw-r--r--', 'root/root', `.${HELPER_POLICY}`],
    ]);
    assertEqual(output(['dpkg-deb', '--field', deb, 'Package', 'Version', 'Architecture', 'Depends']).trim().split('\n'),
        ['Package: mitoshi-cleaner-helper', 'Version: 1.2.3', 'Architecture: all', 'Depends: pkexec']);
    assertEqual(run([`${helperFolder}build-deb.sh`, 'v1', root]).status !== 0, true);
}));
