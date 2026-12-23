// Starts the app in Electron with a stand-in engine and a home folder of its own, and
// reports each check that checks.js made there.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {temporaryHome} from './home.js';

// Much longer than a run takes, so that a slow computer is not taken for a hang.
const RUN_SECONDS = Number(process.env.MITOSHI_APP_TEST_SECONDS ?? 240);

// From the app's own packages: the root of the repository has none of Electron.
const electron = createRequire(new URL('../../desktop/app/', import.meta.url))('electron');

function run() {
    const {folder, env, remove} = temporaryHome();
    // Until the app says where its browser keeps things, Electron would use a folder in
    // the real home folder: this one is thrown away with the rest.
    const child = spawn(electron, [`--user-data-dir=${join(folder, 'browser')}`,
        fileURLToPath(new URL('./start.js', import.meta.url))], {
        env: {...env, MITOSHI_TEST_FOLDER: folder},
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const said = [];
    for (const stream of [child.stdout, child.stderr])
        stream.setEncoding('utf8').on('data', part => said.push(part));
    const timer = setTimeout(() => child.kill('SIGKILL'), RUN_SECONDS * 1000);
    return new Promise(resolve => child.on('close', (status, signal) => {
        clearTimeout(timer);
        const report = join(folder, 'report.jsonl');
        const lines = existsSync(report) ? readFileSync(report, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
        remove();
        resolve({status, signal, lines, said: said.join('')});
    }));
}

const {status, signal, lines, said} = await run();

test('the app ran to its end', () => {
    assert.deepEqual({status, signal, last: lines.at(-1)?.name}, {status: 0, signal: null, last: 'end'}, said);
});

for (const {name, error} of lines.filter(line => line.name !== 'end')) {
    test(name, () => {
        if (error)
            assert.fail(error);
    });
}
