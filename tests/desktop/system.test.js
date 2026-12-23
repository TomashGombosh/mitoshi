import assert from 'node:assert/strict';
import process from 'node:process';
import {test} from 'node:test';

import {loadAskGitHub, loadConfig} from '../../desktop/engine/adapters/config.js';
import {run} from '../../desktop/engine/adapters/run.js';
import {systemFor} from '../../desktop/engine/system.js';
import {withFolder, write} from '../fixture.js';
import {fileFrom} from '../platform.js';

const main = fileFrom(import.meta.url, '../../desktop/engine/main.js');

test('a system whose programs in use cannot be read is refused as a whole', () => {
    assert.throws(() => systemFor('sunos'), /cannot check a computer with sunos yet/);
    assert.throws(() => systemFor('constructor'), /cannot check/);
});

test('each system gives the operations that differ', () => {
    assert.deepEqual(Object.keys(systemFor('linux')).sort(), ['broadFolders', 'engineProcess', 'openPaths', 'places',
        'processCommands', 'processPaths', 'programs', 'systemTool']);
});

test('the engine finds nothing where it cannot check', {skip: process.platform === 'linux'}, () => {
    const {status, stdout, stderr} = run([process.execPath, main, 'scan']);

    assert.deepEqual([status, stdout], [2, '']);
    assert.match(stderr, /cannot check a computer with/);
});

test('the settings file is read as the extension reads it', () => withFolder(root => {
    const path = `${root}/config.json`;
    assert.deepEqual([loadConfig(path), loadAskGitHub(path)], [{projectFolders: [], ignore: []}, true]);

    write(path, JSON.stringify({projectFolders: [`${root}/code/`], ignore: [`${root}/code/../keep`], askGitHub: false}));
    assert.deepEqual([loadConfig(path), loadAskGitHub(path)],
        [{projectFolders: [`${root}/code`], ignore: [`${root}/keep`]}, false]);

    for (const [settings, reason] of [
        ['[]', /does not hold settings/],
        ['{"projectFolders": "code"}', /must be a list of folders/],
        ['{"ignore": ["code"]}', /needs full paths, not code/],
        ['not json', /JSON/],
    ]) {
        write(path, settings);
        assert.throws(() => loadConfig(path), reason);
    }
    write(path, '{"askGitHub": "no"}');
    assert.throws(() => loadAskGitHub(path), /must be true or false/);
}));
