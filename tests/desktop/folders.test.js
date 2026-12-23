import assert from 'node:assert/strict';
import {chmodSync, lstatSync, utimesSync} from 'node:fs';
import {parse} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';

import {
    changedSince, containsGitEntry, exists, findFolders, isFile, isFolder, isPlainFolder, modifiedTime, namesIn,
    readText, realPath,
} from '../../desktop/engine/adapters/folders.js';
import {link, makeFolder, withFolder, write} from '../fixture.js';

const needsModes = {skip: process.platform === 'win32' ? 'Windows has no such permissions' : false};
const below = (root, paths) => paths.map(path => path.slice(root.length + 1)).sort();

test('folders are found by name, and never behind a link, in .git or inside a match', () => withFolder(root => {
    for (const path of [
        'app/node_modules/lib/node_modules/x', 'app/src/build/x', 'app/.git/build/x', 'other/build/x',
        'infra/.terraform/providers/registry/x', 'infra/.terraform/modules/vpc/build/x', 'app/named/build.txt',
    ])
        write(`${root}/projects/${path}`, 'x');
    write(`${root}/elsewhere/build/x`, 'x');
    link(`${root}/projects/linked`, `${root}/elsewhere`);
    link(`${root}/projects/other/node_modules`, `${root}/elsewhere`);

    const {folders, error} = findFolders(`${root}/projects`, ['node_modules', 'build']);

    assert.equal(error, null);
    assert.deepEqual(below(`${root}/projects`, folders),
        ['app/node_modules', 'app/src/build', 'infra/.terraform/providers', 'other/build']);
}));

test('the searched folder can match itself, and one that is a link is not entered', () => withFolder(root => {
    write(`${root}/build/deep/build/x`, 'x');
    link(`${root}/linked`, `${root}/build`);

    assert.deepEqual(findFolders(`${root}/build`, ['build']), {folders: [`${root}/build`], error: null});
    assert.deepEqual(findFolders(`${root}/linked`, ['build']), {folders: [], error: null});
}));

test('what cannot be searched is told, and what was found still counts', needsModes, () => withFolder(root => {
    write(`${root}/open/build/x`, 'x');
    write(`${root}/closed/build/x`, 'x');
    chmodSync(`${root}/closed`, 0);
    try {
        const {folders, error} = findFolders(root, ['build']);

        assert.deepEqual(below(root, folders), ['open/build']);
        assert.match(error, /closed/);
        assert.throws(() => containsGitEntry(`${root}/closed`), /closed/);
        assert.throws(() => changedSince(`${root}/closed`, 0), /closed/);
        // What may not be looked at is never taken for something missing.
        assert.equal(exists(`${root}/closed/build`), true);
        assert.throws(() => modifiedTime(`${root}/closed/build`), /closed/);
    } finally {
        chmodSync(`${root}/closed`, 0o755);
    }
}));

test('a folder that is gone is an error, not an empty one', () => withFolder(root => {
    assert.match(findFolders(`${root}/gone`, ['build']).error, /gone/);
    for (const read of [containsGitEntry, namesIn, path => changedSince(path, 0)])
        assert.throws(() => read(`${root}/gone`), /gone/);
}));

test('a .git is found however deep, but not behind a link', () => withFolder(root => {
    makeFolder(`${root}/a/b/c`);
    makeFolder(`${root}/elsewhere/.git`);
    link(`${root}/a/linked`, `${root}/elsewhere`);
    assert.equal(containsGitEntry(`${root}/a`), false);

    write(`${root}/a/b/c/.git`, 'gitdir: x');
    assert.equal(containsGitEntry(`${root}/a`), true);
}));

test('only files count as changed, and not those of Git', () => withFolder(root => {
    const since = 1600000000;
    write(`${root}/app/src/file`, 'x');
    write(`${root}/app/.git/index`, 'x');
    utimesSync(`${root}/app/src/file`, since, since);
    assert.equal(changedSince(`${root}/app`, since), false);
    assert.equal(changedSince(`${root}/app`, since - 1), true);

    // Whole seconds are compared, so that nothing newer is missed.
    utimesSync(`${root}/app/src/file`, since, since + 0.5);
    assert.equal(changedSince(`${root}/app`, since + 0.75), true);
}));

test('a link is told apart from what it leads to', () => withFolder(root => {
    write(`${root}/real/inner/file.txt`, 'text');
    link(`${root}/linked`, `${root}/real`);
    link(`${root}/broken`, `${root}/gone`);
    const names = ['real', 'linked', 'broken', 'gone'].map(name => `${root}/${name}`);

    assert.deepEqual(names.map(isFolder), [true, false, false, false]);
    assert.deepEqual(names.map(exists), [true, true, true, false]);
    assert.equal(isFolder(`${root}/linked/`), false);
    assert.deepEqual(['real/inner/file.txt', 'real', 'broken'].map(path => isFile(`${root}/${path}`)),
        [true, false, false]);
    assert.deepEqual(['real/inner', 'linked/inner', 'real/gone'].map(path => isPlainFolder(root, path)),
        [true, false, false]);
    assert.deepEqual(namesIn(root).sort(), ['broken', 'linked', 'real']);
    assert.equal(readText(`${root}/real/inner/file.txt`), 'text');
}));

test('the time of a change is in microseconds, and that of a link is its own', () => withFolder(root => {
    write(`${root}/file`, 'x');
    link(`${root}/linked`, `${root}/file`);
    utimesSync(`${root}/file`, 1000, 1600000000.25);

    assert.equal(modifiedTime(`${root}/file`), 1600000000250000);
    assert.equal(modifiedTime(`${root}/linked`), Number(lstatSync(`${root}/linked`, {bigint: true}).mtimeNs / 1000n));
}));

test('a real path follows links, also where the end is missing', () => withFolder(root => {
    makeFolder(`${root}/real/inner`);
    link(`${root}/linked`, `${root}/real`);
    link(`${root}/dangling`, `${root}/real/gone`);

    assert.equal(realPath(`${root}/linked/inner`), `${root}/real/inner`);
    assert.equal(realPath(`${root}/linked/new/deep`), `${root}/real/new/deep`);
    assert.equal(realPath(`${root}/dangling/deep`), `${root}/real/gone/deep`);
    assert.equal(realPath(root), root);
    assert.equal(realPath(parse(root).root).endsWith('/'), true);
}));

test('links that lead to one another end somewhere', () => withFolder(root => {
    link(`${root}/a`, `${root}/b`);
    link(`${root}/b`, `${root}/a`);

    assert.equal(realPath(`${root}/a/deep`).startsWith(`${root}/`), true);
}));
