import {worktreeCleaner} from '../../extension/engine/cleaners.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {processPaths} from '../../extension/engine/adapters/processes.js';
import {output} from '../../extension/engine/adapters/run.js';
import {noPullRequests, withRepository, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

function scanWorktrees({projects}, {ignore = [], pullRequests = null} = {}) {
    const report = worktreeCleaner({
        loadConfig: () => ({projectFolders: [projects], ignore}),
        pullRequests: repositories => repositories.map(() => pullRequests),
        processPaths,
    }).scan();
    const byName = Object.fromEntries(
        report.findings.map(finding => [GLib.path_get_basename(finding.details.path), finding]));
    return {...report, byName};
}

const pullRequest = fields =>
    ({number: 1, state: 'MERGED', isCrossRepository: false, ...fields});

test('a worktree merged through a merge commit may be removed', () => withRepository(repo => {
    const path = repo.addMergedWorktree('done');
    const {byName, errors} = scanWorktrees(repo);

    assertEqual(errors, []);
    assertEqual(byName.done.blockers, []);
    assertEqual(byName.done.label, 'app: done');
    assertEqual(byName.done.kind, 'permanent');
    assertEqual(byName.done.sizeBytes > 0, true);
    assertEqual(byName.done.details.path, path);
    assertEqual(byName.done.details.mergeCheck, 'history');
}));

test('a new branch without commits does not count as merged', () => withRepository(repo => {
    repo.addWorktree('fresh');
    // Even once main has moved on past it.
    repo.addMergedWorktree('other');

    assertEqual(scanWorktrees(repo).byName.fresh.blockers, ['not merged']);
}));

test('unsaved work, a lock, a detached HEAD or a rebase each block removal', () => withRepository(repo => {
    write(`${repo.addMergedWorktree('untracked')}/notes.txt`, 'unsaved');
    repo.git(repo.app, 'worktree', 'lock', repo.addMergedWorktree('locked'));
    repo.git(repo.addMergedWorktree('detached'), 'switch', '-q', '--detach');
    const rebasing = repo.addMergedWorktree('rebasing');
    const gitDirectory = repo.git(rebasing, 'rev-parse', '--absolute-git-dir');
    write(`${gitDirectory}/rebase-merge/head-name`, 'refs/heads/rebasing\n');

    const {byName} = scanWorktrees(repo);

    assertEqual(byName.untracked.blockers, ['has uncommitted changes']);
    assertEqual(byName.locked.blockers, ['locked in Git']);
    assertEqual(byName.detached.blockers.includes('not on a branch'), true);
    assertEqual(byName.rebasing.blockers, ['has a merge or rebase in progress']);
}));

test('a worktree a process is working in is in use', () => withRepository(repo => {
    const path = repo.addMergedWorktree('busy');
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    launcher.set_cwd(path);
    const sleeper = launcher.spawnv(['sleep', '60']);
    try {
        assertEqual(scanWorktrees(repo).byName.busy.blockers, ['in use']);
    } finally {
        sleeper.force_exit();
        sleeper.wait(null);
    }
}));

test('ignored files that would be deleted are listed', () => withRepository(repo => {
    write(`${repo.app}/.git/info/exclude`, '.env.local\ncache/\n');
    const path = repo.addMergedWorktree('secrets');
    write(`${path}/.env.local`, 'TOKEN=1');
    write(`${path}/cache/data`, 'x');

    const {byName} = scanWorktrees(repo);

    assertEqual(byName.secrets.blockers, []);
    assertEqual(byName.secrets.details.ignored, ['.env.local', 'cache/']);
}));

test('a merged pull request covers a squash merge, but not later commits', () => withRepository(repo => {
    const squashed = repo.addWorktree('squashed');
    const squashedHead = repo.commit(squashed, 'feature.txt');
    const extended = repo.addWorktree('extended');
    const extendedHead = repo.commit(extended, 'first-part.txt');
    repo.commit(extended, 'after-merge.txt');

    const {byName} = scanWorktrees(repo, {
        pullRequests: [
            pullRequest({number: 1, headRefName: 'squashed', headRefOid: squashedHead}),
            pullRequest({number: 2, headRefName: 'extended', headRefOid: extendedHead}),
        ],
    });

    assertEqual(byName.squashed.blockers, []);
    assertEqual(byName.squashed.details.pullRequest, 1);
    assertEqual(byName.extended.blockers, ['not merged']);
}));

test('an open or newer pull request, or one from a fork, is not a merge', () => withRepository(repo => {
    const reopened = repo.addWorktree('reopened');
    const reopenedHead = repo.commit(reopened, 'a.txt');
    const forked = repo.addWorktree('forked');
    const forkedHead = repo.commit(forked, 'b.txt');

    const {byName} = scanWorktrees(repo, {
        pullRequests: [
            pullRequest({number: 1, headRefName: 'reopened', headRefOid: reopenedHead}),
            pullRequest({number: 2, headRefName: 'reopened', headRefOid: reopenedHead, state: 'OPEN'}),
            pullRequest({number: 3, headRefName: 'forked', headRefOid: forkedHead, isCrossRepository: true}),
        ],
    });

    assertEqual(byName.reopened.blockers, ['not merged']);
    assertEqual(byName.forked.blockers, ['not merged']);
}));

test('ignored folders are left out, and outside ones are blocked', () => withRepository(repo => {
    const ignored = repo.addMergedWorktree('ignored');
    repo.addMergedWorktree('outside', `${repo.root}/elsewhere`);

    const {byName} = scanWorktrees(repo, {ignore: [ignored]});

    assertEqual(Object.keys(byName), ['outside']);
    assertEqual(byName.outside.blockers, ['outside your project folders']);
}));

test('a worktree holding a folder to leave alone is not offered', () => withRepository(repo => {
    const holder = repo.addMergedWorktree('holder');
    repo.addMergedWorktree('free');

    const {byName} = scanWorktrees(repo, {ignore: [`${holder}/keep`]});

    assertEqual(Object.keys(byName), ['free']);
}));

test('a worktree Git knows through a link is still recognised as one to leave alone', () => withRepository(repo => {
    const kept = repo.addMergedWorktree('kept');
    // Its folder was moved, and a link left where it was.
    const moved = `${repo.root}/moved`;
    output(['mv', `${repo.projects}/app-worktrees`, moved]);
    Gio.File.new_for_path(`${repo.projects}/app-worktrees`).make_symbolic_link(moved, null);

    assertEqual(Object.keys(scanWorktrees(repo).byName), ['kept']);
    assertEqual(scanWorktrees(repo).byName.kept.details.path, kept);
    assertEqual(scanWorktrees(repo, {ignore: [`${moved}/kept`]}).byName, {});
}));

test('scanning does not run a repository file system monitor', () => withRepository(repo => {
    repo.addMergedWorktree('monitored');
    const marker = `${repo.root}/monitor-ran`;
    repo.git(repo.app, 'config', 'core.fsmonitor', `touch ${marker};`);

    scanWorktrees(repo);

    assertEqual(GLib.file_test(marker, GLib.FileTest.EXISTS), false);
}));

test('a broken repository is reported and the others are still scanned', () => withRepository(repo => {
    repo.addMergedWorktree('done');
    write(`${repo.projects}/broken/.git`, 'gitdir: /nonexistent\n');

    const {byName, errors} = scanWorktrees(repo);

    assertEqual(Object.keys(byName), ['done']);
    assertEqual(errors.length, 1);
    assertEqual(errors[0].startsWith(`${repo.projects}/broken: git failed`), true);
}));

test('no chosen folders is reported, not shown as nothing to clean', () => {
    const report = worktreeCleaner({
        loadConfig: () => ({projectFolders: [], ignore: []}),
        pullRequests: noPullRequests,
        processPaths: () => [],
    }).scan();

    assertEqual(report, {findings: [], errors: ['No project folders are chosen yet']});
});

test('GitHub is asked about every repository at once, and each answer is its own', () => withRepository(repo => {
    const done = repo.addMergedWorktree('done');
    const other = `${repo.projects}/other`;
    output(['git', 'clone', '-q', `${repo.root}/origin.git`, other]);
    const fix = `${repo.projects}/other-worktrees/fix`;
    repo.git(other, 'worktree', 'add', '-q', '-b', 'fix', fix);
    const answers = {
        [repo.app]: [pullRequest({headRefName: 'done', state: 'OPEN', headRefOid: repo.git(done, 'rev-parse', 'HEAD')})],
        [other]: [pullRequest({headRefName: 'fix', headRefOid: repo.git(fix, 'rev-parse', 'HEAD')})],
    };
    const asked = [];
    const report = worktreeCleaner({
        loadConfig: () => ({projectFolders: [repo.projects], ignore: []}),
        pullRequests: repositories => {
            asked.push([...repositories].sort());
            return repositories.map(repository => answers[repository]);
        },
        processPaths,
    }).scan();

    assertEqual(asked, [[repo.app, other].sort()]);
    // Repositories come in the order the disk lists them.
    assertEqual(report.findings.map(finding => [finding.details.branch, finding.blockers]).sort(),
        [['done', ['not merged']], ['fix', []]]);
}));

test('an unmerged worktree left for 30 days is pointed out, and still never offered', () => withRepository(repo => {
    const path = repo.addWorktree('idea');
    repo.commit(path, 'idea.txt');
    repo.addMergedWorktree('done');
    const day = 24 * 60 * 60;
    const today = GLib.DateTime.new_now_utc().to_unix();
    const scanAt = days => {
        const report = worktreeCleaner({
            loadConfig: () => ({projectFolders: [repo.projects], ignore: []}),
            pullRequests: noPullRequests,
            processPaths,
            now: () => today + days * day,
        }).scan();
        return Object.fromEntries(report.findings.map(finding =>
            [finding.details.branch, [finding.details.untouched, finding.blockers]]));
    };

    assertEqual(scanAt(29), {done: [false, []], idea: [false, ['not merged']]});
    assertEqual(scanAt(31), {done: [false, []], idea: [true, ['not merged']]});

    // A file changed since counts as work, committed or not.
    output(['touch', '-d', `@${today + 10 * day}`, `${path}/idea.txt`]);
    assertEqual(scanAt(31).idea[0], false);
}));
