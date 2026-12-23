import assert from 'node:assert/strict';
import {chmodSync, linkSync, lstatSync} from 'node:fs';
import process from 'node:process';
import {test} from 'node:test';

import {folderSizes, readableBytes, sizeBytes} from '../../desktop/engine/adapters/size.js';
import {link, makeFolder, withFolder, write} from '../fixture.js';
import {onAnotherDevice} from './stand-ins.js';

const needsModes = {skip: process.platform === 'win32' ? 'Windows has no such permissions' : false};
const BIG = 'x'.repeat(200000);
const used = path => lstatSync(path).blocks * 512;

test('a folder uses what its files, links and folders use', () => withFolder(root => {
    write(`${root}/app/a`, BIG);
    write(`${root}/app/inner/b`, BIG);
    write(`${root}/elsewhere/c`, BIG);
    link(`${root}/app/linked`, `${root}/elsewhere`);

    const parts = ['app', 'app/a', 'app/inner', 'app/inner/b', 'app/linked'].map(path => used(`${root}/${path}`));
    assert.equal(sizeBytes(`${root}/app`), parts.reduce((total, part) => total + part));
    assert.equal(sizeBytes(`${root}/app`) >= 400000, true);
    // The link given is measured, not what it leads to.
    assert.equal(sizeBytes(`${root}/app/linked`), used(`${root}/app/linked`));
}));

test('a file with several names is counted once', () => withFolder(root => {
    write(`${root}/app/a`, BIG);
    makeFolder(`${root}/app/inner`);
    const before = sizeBytes(`${root}/app`);
    linkSync(`${root}/app/a`, `${root}/app/b`);
    linkSync(`${root}/app/a`, `${root}/app/inner/c`);

    assert.equal(sizeBytes(`${root}/app`) - before < 100000, true);
}));

test('sizes are given for each folder down to a depth', () => withFolder(root => {
    write(`${root}/one/two/three/file`, BIG);

    const {folders, unreadable} = folderSizes(root, 2);

    assert.deepEqual(folders.map(({path}) => path).sort(), [root, `${root}/one`, `${root}/one/two`]);
    assert.equal(folders.every(folder => folder.sizeBytes >= 200000), true);
    assert.deepEqual(unreadable, []);
}));

test('nothing on another disk is counted', () => withFolder(root => {
    write(`${root}/app/file`, BIG);
    write(`${root}/app/disk/file`, BIG);

    onAnotherDevice(`${root}/app/disk`, () => {
        assert.equal(sizeBytes(`${root}/app`), used(`${root}/app`) + used(`${root}/app/file`));
        assert.deepEqual(folderSizes(`${root}/app`, 1).folders.map(({path}) => path), [`${root}/app`]);
    });
}));

test('a size with parts that cannot be read is an error, or says so', needsModes, () => withFolder(root => {
    write(`${root}/app/file`, BIG);
    write(`${root}/app/closed/file`, BIG);
    chmodSync(`${root}/app/closed`, 0);
    try {
        assert.throws(() => sizeBytes(`${root}/app`), /could not be measured: .*closed/);
        assert.equal(readableBytes(`${root}/app`) >= 200000, true);
        const {unreadable} = folderSizes(`${root}/app`, 0);
        assert.equal(unreadable.length === 1 && unreadable[0].startsWith(`${root}/app/closed`), true);
    } finally {
        chmodSync(`${root}/app/closed`, 0o755);
    }
}));

test('something missing has no size', () => withFolder(root => {
    assert.throws(() => sizeBytes(`${root}/gone`), /could not be measured/);
    assert.equal(readableBytes(`${root}/gone`), 0);
}));
