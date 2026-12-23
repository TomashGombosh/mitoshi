// A disk that is really mounted. Mounting needs root and tests never run as root, so
// CI mounts it first and names the folder that holds it as `disk`.
import assert from 'node:assert/strict';
import process from 'node:process';
import {test} from 'node:test';

import {removeFolder, removePaths} from '../../../desktop/engine/adapters/folders.js';
import {folderSizes, sizeBytes} from '../../../desktop/engine/adapters/size.js';
import {exists, read, write} from '../../fixture.js';

const outer = process.env.MITOSHI_TEST_MOUNT;

test('a mounted disk is neither counted nor touched', {skip: outer ? false : 'MITOSHI_TEST_MOUNT is not set'}, () => {
    write(`${outer}/disk/keep`, 'x'.repeat(300000));
    write(`${outer}/build/x`, 'x');

    assert.equal(sizeBytes(outer) < 100000, true);
    assert.equal(folderSizes(outer, 1).folders.some(({path}) => path === `${outer}/disk`), false);

    removePaths([outer]);
    assert.equal(exists(`${outer}/build`), false);
    assert.throws(() => removeFolder(outer), /another device: .*disk/);
    assert.equal(read(`${outer}/disk/keep`).length, 300000);
});
