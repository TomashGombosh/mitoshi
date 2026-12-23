import assert from 'node:assert/strict';
import {chmodSync} from 'node:fs';
import {basename} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';

import {containsCheckout, hasUncommittedChanges, worktrees} from '../../desktop/engine/adapters/git.js';
import {findRepositories} from '../../desktop/engine/adapters/repositories.js';
import {leftoverCleaner, worktreeCleaner} from '../../desktop/engine/cleaners.js';
import {exists, link, makeFolder, noPullRequests, now, withFolder, withRepository, write} from '../fixture.js';

const needsModes = {skip: process.platform === 'win32' ? 'Windows has no such permissions' : false};

test('checkouts are found down to four levels, and nothing inside one', () => withFolder(root => {
    for (const path of ['app', 'app/inner', 'a/b/c/deep', 'a/b/c/d/deeper', '.hidden/app', 'node_modules/lib'])
        makeFolder(`${root}/code/${path}/.git`);
    makeFolder(`${root}/elsewhere/.git`);
    write(`${root}/code/worktree/.git`, 'gitdir: x');
    link(`${root}/code/linked`, `${root}/elsewhere`);

    assert.deepEqual(findRepositories(`${root}/code`).sort(),
        ['a/b/c/deep', 'app', 'worktree'].map(path => `${root}/code/${path}`));
}));

test('a folder that cannot be searched is an error unless asked otherwise', needsModes, () => withFolder(root => {
    makeFolder(`${root}/app/.git`);
    makeFolder(`${root}/closed`);
    chmodSync(`${root}/closed`, 0);
    try {
        assert.throws(() => findRepositories(root), /closed/);
        assert.deepEqual(findRepositories(root, {skipUnreadable: true}), [`${root}/app`]);
    } finally {
        chmodSync(`${root}/closed`, 0o755);
    }
}));

test('a checkout inside a worktree is found, and the worktree itself is not one', () => withRepository(repo => {
    const path = repo.addWorktree('feature');
    write(`${path}/node_modules/lib/.git/config`, 'x');
    assert.equal(containsCheckout(path), false);

    write(`${path}/vendor/tool/.git`, 'gitdir: x');
    assert.equal(containsCheckout(path), true);
    assert.throws(() => containsCheckout(`${path}/vendor`), /\.git/);
}));

// The same rules decide on every system; only what is in use is asked in its own way.
test('a finished worktree and a build folder are found and removed', () => withRepository(repo => {
    const loadConfig = () => ({projectFolders: [repo.projects], ignore: []});
    const later = () => now() + 2 * 24 * 60 * 60;
    const processPaths = () => [];
    const finished = repo.addMergedWorktree('finished');
    write(`${repo.addMergedWorktree('changed')}/new.txt`, 'x');
    write(`${repo.app}/package.json`, '{}');
    write(`${repo.app}/.gitignore`, 'node_modules\n');
    write(`${repo.app}/node_modules/lib/index.js`, 'x'.repeat(200000));
    assert.equal(hasUncommittedChanges(finished), false);
    assert.equal(worktrees(repo.app).length, 3);

    const old = worktreeCleaner({loadConfig, pullRequests: noPullRequests, processPaths});
    const found = Object.fromEntries(old.scan().findings.map(finding => [basename(finding.details.path), finding]));
    assert.deepEqual([found.finished.blockers, found.changed.blockers], [[], ['has uncommitted changes']]);
    old.remove(found.finished);
    assert.equal(old.remove(found.changed).removed, false);
    assert.deepEqual([exists(finished), exists(found.changed.details.path)], [false, true]);

    const leftovers = leftoverCleaner({loadConfig, processPaths, now: later});
    const [dependencies] = leftovers.scan().findings;
    assert.deepEqual([dependencies.blockers, dependencies.sizeBytes >= 200000], [[], true]);
    leftovers.remove(dependencies);
    assert.deepEqual([exists(`${repo.app}/node_modules`), exists(`${repo.app}/package.json`)], [false, true]);
}));
