import {worktreeCleaner} from '../../extension/engine/cleaners.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {removeWorktree} from '../../extension/engine/adapters/git.js';
import {processPaths} from '../../extension/engine/adapters/processes.js';
import {output} from '../../extension/engine/adapters/run.js';
import {clean} from '../../extension/engine/app/clean.js';
import {noPullRequests, withRepository, write} from '../fixture.js';
import {assertEqual, assertFails, test} from '../harness.js';

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);

function cleanerFor({projects}) {
    return worktreeCleaner({
        loadConfig: () => ({projectFolders: [projects], ignore: []}),
        pullRequests: noPullRequests,
        processPaths,
    });
}

function findingFor(cleaner, path) {
    return cleaner.scan().findings.find(finding => finding.details.path === path);
}

test('clean removes a merged worktree and keeps its branch and stashes', () => withRepository(async repo => {
    const path = repo.addMergedWorktree('done');
    write(`${path}/done.txt`, 'work in progress');
    repo.git(path, 'stash');
    const cleaner = cleanerFor(repo);
    const {id, sizeBytes} = findingFor(cleaner, path);

    const report = await clean([cleaner], [id]);

    assertEqual(report.removed, [{id, label: 'app: done', freedBytes: sizeBytes}]);
    assertEqual(report.skipped, []);
    assertEqual(exists(path), false);
    assertEqual(repo.git(repo.app, 'branch', '--list', 'done'), 'done');
    assertEqual(repo.git(repo.app, 'stash', 'list').split('\n').length, 1);
}));

test('an id from before a change no longer removes anything', () => withRepository(async repo => {
    write(`${repo.app}/.git/info/exclude`, '.env\n');
    const withNewSecret = repo.addMergedWorktree('secret');
    const withNewCommit = repo.addMergedWorktree('commit');
    const cleaner = cleanerFor(repo);
    const ids = [findingFor(cleaner, withNewSecret).id, findingFor(cleaner, withNewCommit).id];

    write(`${withNewSecret}/.env`, 'TOKEN=1');
    repo.commit(withNewCommit, 'more.txt');
    repo.merge('commit');
    const report = await clean([cleaner], ids);

    assertEqual(report.removed, []);
    assertEqual(report.skipped.map(item => item.id), ids);
    assertEqual([exists(withNewSecret), exists(withNewCommit)], [true, true]);
}));

test('removal checks again after the scan', () => withRepository(repo => {
    const busy = repo.addMergedWorktree('busy');
    const dirty = repo.addMergedWorktree('dirty');
    const cleaner = cleanerFor(repo);
    const findings = cleaner.scan().findings;
    const byPath = path => findings.find(finding => finding.details.path === path);

    write(`${dirty}/notes.txt`, 'unsaved');
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    launcher.set_cwd(busy);
    const sleeper = launcher.spawnv(['sleep', '60']);
    try {
        assertEqual(cleaner.remove(byPath(busy)), {removed: false, reason: 'in use'});
        assertEqual(cleaner.remove(byPath(dirty)), {removed: false, reason: 'has uncommitted changes'});
        assertEqual([exists(busy), exists(dirty)], [true, true]);
    } finally {
        sleeper.force_exit();
        sleeper.wait(null);
    }
}));

test('a worktree that holds a folder ignored since the scan stays', () => withRepository(repo => {
    const holder = repo.addMergedWorktree('holder');
    const ignore = [];
    const cleaner = worktreeCleaner({
        loadConfig: () => ({projectFolders: [repo.projects], ignore}),
        pullRequests: noPullRequests,
        processPaths,
    });
    const finding = findingFor(cleaner, holder);
    assertEqual(finding.blockers, []);

    ignore.push(`${holder}/keep`);

    assertEqual(cleaner.remove(finding), {removed: false, reason: 'no longer a worktree to clean'});
    assertEqual(exists(holder), true);
}));

test('untracked files block removal even if Git is set to hide them', () => withRepository(async repo => {
    repo.git(repo.app, 'config', 'status.showUntrackedFiles', 'no');
    const path = repo.addMergedWorktree('hidden');
    const cleaner = cleanerFor(repo);
    const {id} = findingFor(cleaner, path);
    write(`${path}/notes.txt`, 'unsaved');

    const report = await clean([cleaner], [id]);

    assertEqual(report.removed, []);
    assertEqual(exists(`${path}/notes.txt`), true);
}));

test('a worktree holding another checkout is not removed', () => withRepository(async repo => {
    write(`${repo.app}/.git/info/exclude`, 'vendor/\nnode_modules/\n');
    const outer = repo.addMergedWorktree('outer');
    output(['git', 'init', '-q', `${outer}/vendor/experiment`]);
    // A dependency cloned by a package manager is not the user's work.
    const dependencies = repo.addMergedWorktree('dependencies');
    output(['git', 'init', '-q', `${dependencies}/node_modules/library`]);
    const cleaner = cleanerFor(repo);
    const report = cleaner.scan();
    const byPath = path => report.findings.find(finding => finding.details.path === path);

    assertEqual(byPath(outer).blockers, ['contains another Git checkout']);
    assertEqual(byPath(dependencies).blockers, []);
    assertEqual((await clean([cleaner], [byPath(outer).id])).removed, []);
    assertEqual(exists(`${outer}/vendor/experiment/.git`), true);
}));

test('removal refuses a worktree whose ignored files changed after the scan', () => withRepository(repo => {
    write(`${repo.app}/.git/info/exclude`, '.env\n');
    const path = repo.addMergedWorktree('secret');
    const cleaner = cleanerFor(repo);
    const finding = findingFor(cleaner, path);

    write(`${path}/.env`, 'TOKEN=1');

    assertEqual(cleaner.remove(finding), {removed: false, reason: 'changed since it was checked'});
    assertEqual(exists(`${path}/.env`), true);
}));

// The last line of defence, should a change slip in after our own checks.
test('Git itself refuses a worktree with unsaved files', () => withRepository(async repo => {
    const changed = repo.addMergedWorktree('changed');
    write(`${changed}/changed.txt`, 'edited');
    const untracked = repo.addMergedWorktree('untracked');
    write(`${untracked}/notes.txt`, 'unsaved');
    repo.git(repo.app, 'config', 'status.showUntrackedFiles', 'no');

    await assertFails(() => removeWorktree(repo.app, changed), /git failed/);
    await assertFails(() => removeWorktree(repo.app, untracked), /git failed/);
    assertEqual([exists(`${changed}/changed.txt`), exists(`${untracked}/notes.txt`)], [true, true]);
}));
