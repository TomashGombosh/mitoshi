import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {processPaths} from '../../extension/engine/adapters/processes.js';
import {output} from '../../extension/engine/adapters/run.js';
import {clean} from '../../extension/engine/app/clean.js';
import {leftoverCleaner} from '../../extension/engine/cleaners/leftovers.js';
import {worktreeCleaner} from '../../extension/engine/cleaners/worktrees.js';
import {restoreHint} from '../../extension/engine/domain/leftover.js';
import {noPullRequests, withProcess, withRepository, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const DAY = 24 * 60 * 60;
// Seen from two days ahead, the files a test writes are old.
const later = () => GLib.DateTime.new_now_utc().to_unix() + 2 * DAY;
const now = () => GLib.DateTime.new_now_utc().to_unix();

function cleanerFor({projects}, {ignore = [], clock = later, folders = [projects]} = {}) {
    return leftoverCleaner({
        loadConfig: () => ({projectFolders: folders, ignore}),
        processPaths,
        now: clock,
    });
}

function scanByLabel(cleaner) {
    const report = cleaner.scan();
    return {...report, byLabel: Object.fromEntries(report.findings.map(item => [item.label, item]))};
}

// A JavaScript and Android project with every kind of leftover.
function addProject({app, git}) {
    write(`${app}/.gitignore`, 'node_modules/\nbuild/\ndist/\n.cxx/\n.terraform/\n');
    write(`${app}/package.json`, '{}');
    write(`${app}/package-lock.json`, '{}');
    write(`${app}/android/build.gradle`, '');
    write(`${app}/infra/main.tf`, '');
    git(app, 'add', '-A');
    git(app, 'commit', '-q', '-m', 'project');
    write(`${app}/node_modules/library/index.js`, '1');
    write(`${app}/android/build/app.apk`, '1');
    write(`${app}/android/.cxx/cache`, '1');
    write(`${app}/infra/.terraform/providers/aws`, '1');
    write(`${app}/infra/.terraform/environment`, 'prod');
}

test('each leftover says how to get it back', () => {
    assertEqual(restoreHint('node_modules', 'app', ['package.json', 'yarn.lock']), 'yarn install');
    assertEqual(restoreHint('node_modules', 'app', ['package.json', 'pnpm-lock.yaml']), 'pnpm install');
    assertEqual(restoreHint('node_modules', 'app', ['package.json']), 'npm install');
    assertEqual(restoreHint('target', 'app', ['Cargo.toml']), 'build the project again');
    assertEqual(restoreHint('providers', '.terraform', []), 'terraform init');
    assertEqual(restoreHint('providers', 'src', []), null);
    assertEqual(restoreHint('build', 'docs', ['README.md']), null);
    assertEqual(restoreHint('constructor', 'app', ['package.json']), null);
});

test('leftovers are found and removed, and nothing else', () => withRepository(async repo => {
    addProject(repo);
    const cleaner = cleanerFor(repo);
    const {byLabel, errors} = scanByLabel(cleaner);

    assertEqual(errors, []);
    assertEqual(Object.keys(byLabel).sort(), [
        'app: android/.cxx', 'app: android/build', 'app: infra/.terraform/providers', 'app: node_modules',
    ]);
    assertEqual(byLabel['app: node_modules'].blockers, []);
    assertEqual(byLabel['app: node_modules'].details.restore, 'npm ci');

    // All in one run: removing one must not make the next look recently changed.
    const report = await clean([cleaner], Object.values(byLabel).map(item => item.id));

    assertEqual([report.removed.length, report.skipped], [4, []]);
    assertEqual(exists(`${repo.app}/node_modules`), false);
    assertEqual(exists(`${repo.app}/package.json`), true);
    assertEqual(exists(`${repo.app}/infra/.terraform/environment`), true);
}));

test('a folder that Git tracks or does not ignore is never offered', () => withRepository(repo => {
    write(`${repo.app}/.gitignore`, 'dist/\n');
    write(`${repo.app}/package.json`, '{}');
    // Committed on purpose, despite the ignore rule.
    write(`${repo.app}/dist/release.js`, '1');
    repo.git(repo.app, 'add', '-f', 'dist/release.js');
    // Not ignored at all.
    write(`${repo.app}/build/script.js`, '1');

    assertEqual(scanByLabel(cleanerFor(repo)).findings, []);
}));

test('a folder outside any checkout or behind a link is not offered', () => withRepository(repo => {
    write(`${repo.projects}/loose/package.json`, '{}');
    write(`${repo.projects}/loose/node_modules/a`, '1');
    write(`${repo.root}/elsewhere/precious`, '1');
    write(`${repo.app}/.gitignore`, 'node_modules\n');
    write(`${repo.app}/package.json`, '{}');
    Gio.File.new_for_path(`${repo.app}/node_modules`).make_symbolic_link(`${repo.root}/elsewhere`, null);

    const {findings, errors} = scanByLabel(cleanerFor(repo));

    assertEqual([findings, errors], [[], []]);
}));

test('recent work, a running process or a checkout inside blocks removal', () => withRepository(repo => {
    addProject(repo);
    output(['git', 'init', '-q', `${repo.app}/android/build/experiment`]);

    const recent = scanByLabel(cleanerFor(repo, {clock: now})).byLabel;
    assertEqual(recent['app: node_modules'].blockers, ['project changed recently']);

    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    launcher.set_cwd(repo.app);
    const sleeper = launcher.spawnv(['sleep', '60']);
    try {
        const busy = scanByLabel(cleanerFor(repo)).byLabel;
        assertEqual(busy['app: node_modules'].blockers, ['in use']);
        assertEqual(busy['app: android/build'].blockers, ['contains another Git checkout', 'in use']);
    } finally {
        sleeper.force_exit();
        sleeper.wait(null);
    }
}));

test('removal checks again after the scan', () => withRepository(repo => {
    addProject(repo);
    let time = later();
    const cleaner = cleanerFor(repo, {clock: () => time});
    const {byLabel} = scanByLabel(cleaner);

    repo.git(repo.app, 'add', '-f', 'android/build/app.apk');
    assertEqual(cleaner.remove(byLabel['app: android/build']),
        {removed: false, reason: 'no longer a folder that can be made again'});

    time = now();
    assertEqual(cleaner.remove(byLabel['app: node_modules']),
        {removed: false, reason: 'project changed recently'});
    assertEqual([exists(`${repo.app}/android/build`), exists(`${repo.app}/node_modules`)], [true, true]);
}));

test('a parent swapped for a link after the scan stops the removal', () => withRepository(repo => {
    addProject(repo);
    const cleaner = cleanerFor(repo);
    const finding = scanByLabel(cleaner).byLabel['app: android/build'];
    const elsewhere = `${repo.root}/elsewhere`;
    output(['cp', '-r', repo.app, elsewhere]);
    output(['mv', `${repo.app}/android`, `${repo.app}/old-android`]);
    Gio.File.new_for_path(`${repo.app}/android`).make_symbolic_link(`${elsewhere}/android`, null);

    assertEqual(cleaner.remove(finding).removed, false);
    assertEqual(exists(`${elsewhere}/android/build/app.apk`), true);
}));

test('a program started in the project after the scan stops the removal', () => withRepository(async repo => {
    addProject(repo);
    const cleaner = cleanerFor(repo);
    const finding = scanByLabel(cleaner).byLabel['app: node_modules'];

    await withProcess(['sleep', '60'], {cwd: repo.app}, () =>
        assertEqual(cleaner.remove(finding), {removed: false, reason: 'in use'}));
    assertEqual(exists(`${repo.app}/node_modules`), true);
}));

test('the ignore list protects a folder and whatever holds it', () => withRepository(repo => {
    addProject(repo);
    const ignore = [`${repo.app}/node_modules`, `${repo.app}/android/build/app.apk`];

    assertEqual(Object.keys(scanByLabel(cleanerFor(repo, {ignore})).byLabel).sort(),
        ['app: android/.cxx', 'app: infra/.terraform/providers']);
    // Everything inside an ignored folder is left alone too.
    assertEqual(Object.keys(scanByLabel(cleanerFor(repo, {ignore: [`${repo.app}/infra`]})).byLabel).sort(),
        ['app: android/.cxx', 'app: android/build', 'app: node_modules']);
}));

test('removing one leftover does not make its neighbours look recently changed', () => withRepository(async repo => {
    addProject(repo);
    output(['find', repo.app, '-type', 'f', '-exec', 'touch', '-d', '3 days ago', '{}', '+']);
    // The folders themselves are brand new, as they are after any removal.
    const cleaner = cleanerFor(repo, {clock: now});
    const {findings} = scanByLabel(cleaner);

    const report = await clean([cleaner], findings.map(item => item.id));

    assertEqual([report.removed.length, report.skipped], [4, []]);
}));

test('nested chosen folders do not report a leftover twice', () => withRepository(repo => {
    addProject(repo);
    const folders = [repo.projects, repo.app];

    assertEqual(scanByLabel(cleanerFor(repo, {folders})).findings.length, 4);
}));

test('a worktree and its own build folder can be ticked together', () => withRepository(async repo => {
    write(`${repo.app}/.git/info/exclude`, 'node_modules/\n');
    const path = repo.addMergedWorktree('done');
    write(`${path}/package.json`, '{}');
    repo.git(path, 'add', '-A');
    repo.git(path, 'commit', '-q', '-m', 'package');
    repo.merge('done');
    write(`${path}/node_modules/a`, '1');

    const cleaners = [
        worktreeCleaner({
            loadConfig: () => ({projectFolders: [repo.projects], ignore: []}),
            pullRequests: noPullRequests,
            processPaths,
        }),
        cleanerFor(repo),
    ];
    const [worktrees, leftovers] = cleaners.map(cleaner => cleaner.scan().findings);

    // Given the other way round, the worktree must still go first.
    const report = await clean(cleaners, [leftovers[0].id, worktrees[0].id]);

    assertEqual(report.removed.map(item => item.id), [worktrees[0].id]);
    assertEqual(report.skipped.map(item => item.reason), ['already removed']);
    assertEqual(exists(path), false);
}));
