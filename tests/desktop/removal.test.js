// What keeps a removal from reaching anything but what was asked for.
import assert from 'node:assert/strict';
import {chmodSync} from 'node:fs';
import {parse} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';

import {isFolder, removeFile, removeFolder, removePaths} from '../../desktop/engine/adapters/folders.js';
import {exists, link, read, withFolder, write} from '../fixture.js';
import {onAnotherDevice, triedToRemove} from './stand-ins.js';

const needsModes = {skip: process.platform === 'win32' ? 'Windows has no such permissions' : false};

test('only full paths are removed, never a whole disk, and one wrong path stops all of them', () => withFolder(root => {
    write(`${root}/build/x`, 'x');
    const refused = ['build', './build', '', '.', '..', `${root}/other/../build`, `${root}/build/`, parse(root).root];

    const tried = triedToRemove(() => refused.forEach(path => {
        assert.throws(() => removeFolder(path), /Not a folder/, path);
        assert.throws(() => removePaths([`${root}/build`, path]), /Only full paths/, path);
        assert.throws(() => removeFile(path), /Only full paths/, path);
    }));

    assert.deepEqual(tried, []);
}));

test('the stand-ins notice a removal', () => withFolder(root => {
    write(`${root}/file`, 'x');

    const tried = triedToRemove(() => assert.throws(() => removeFile(`${root}/file`), /Not in a test/));

    assert.deepEqual([tried, exists(`${root}/file`)], [[`unlinkSync ${root}/file`], true]);
}));

test('a link inside goes and what it leads to stays', () => withFolder(root => {
    write(`${root}/precious/file`, 'keep');
    write(`${root}/build/deep/x`, 'x');
    link(`${root}/build/folder`, `${root}/precious`);
    link(`${root}/build/deep/file`, `${root}/precious/file`);
    link(`${root}/build/broken`, `${root}/gone`);

    removeFolder(`${root}/build`);

    assert.equal(exists(`${root}/build`), false);
    assert.equal(read(`${root}/precious/file`), 'keep');
}));

test('a link given for a folder is refused, and given as a path only the link goes', () => withFolder(root => {
    write(`${root}/precious/file`, 'keep');
    link(`${root}/linked`, `${root}/precious`);

    assert.throws(() => removeFolder(`${root}/linked`), /Not a folder/);
    // The slash would lead to the folder behind the link.
    assert.throws(() => removeFolder(`${root}/linked/`), /Not a folder/);
    assert.throws(() => removePaths([`${root}/linked/`]), /Only full paths/);
    removePaths([`${root}/linked`]);

    assert.equal(exists(`${root}/linked`), false);
    assert.equal(read(`${root}/precious/file`), 'keep');
}));

test('nothing on another disk is removed, and the rest is', () => withFolder(root => {
    write(`${root}/build/disk/keep`, 'keep');
    write(`${root}/build/deep/x`, 'x');
    write(`${root}/trashed/disk/keep`, 'keep');
    write(`${root}/later/x`, 'x');

    onAnotherDevice(`${root}/build/disk`, () =>
        assert.throws(() => removeFolder(`${root}/build`), /another device: .*disk/));
    onAnotherDevice(`${root}/trashed/disk`, () => removePaths([`${root}/trashed`, `${root}/later`]));

    assert.equal(exists(`${root}/build/deep`), false);
    assert.deepEqual([read(`${root}/build/disk/keep`), read(`${root}/trashed/disk/keep`)], ['keep', 'keep']);
    assert.equal(exists(`${root}/later`), false);
}));

test('a removal goes on past what cannot be removed and past what is gone', needsModes, () => withFolder(root => {
    for (const path of ['first/x', 'closed/locked/x', 'closed/open', 'last/x'])
        write(`${root}/${path}`, 'x');
    chmodSync(`${root}/closed/locked`, 0o555);
    try {
        removePaths(['first', 'gone', 'closed', 'last'].map(name => `${root}/${name}`));

        assert.deepEqual(['first', 'closed/open', 'last', 'closed/locked/x'].map(path => exists(`${root}/${path}`)),
            [false, false, false, true]);
        assert.throws(() => removeFolder(`${root}/closed`), /Not all of it could be removed: .*locked/);
    } finally {
        chmodSync(`${root}/closed/locked`, 0o755);
    }
}));

test('removing one file never takes a folder', () => withFolder(root => {
    write(`${root}/emulator.ini`, 'x');
    write(`${root}/folder/x`, 'x');

    removeFile(`${root}/emulator.ini`);
    assert.throws(() => removeFile(`${root}/folder`));
    assert.throws(() => removeFile(`${root}/gone`));

    assert.deepEqual([exists(`${root}/emulator.ini`), isFolder(`${root}/folder`)], [false, true]);
}));
