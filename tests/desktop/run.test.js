import assert from 'node:assert/strict';
import {copyFileSync, mkdtempSync, rmSync} from 'node:fs';
import {basename, delimiter, join} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';

import {findingId} from '../../desktop/engine/adapters/identity.js';
import {findProgram, output, run, runAll} from '../../desktop/engine/adapters/run.js';
import {exists, withFolder} from '../fixture.js';

const node = (code, ...args) => [process.execPath, '-e', code, ...args];
const PRINT_ARGUMENTS = 'process.stdout.write(JSON.stringify(process.argv.slice(1)))';

test('arguments reach a program as they are, never through a shell', () => withFolder(root => {
    const args = [`$(touch ${root}/a)`, `; touch ${root}/b`, `& echo x > ${root}/c`, '%PATH%', '*', 'two words', '"', ''];

    assert.deepEqual(JSON.parse(output(node(PRINT_ARGUMENTS, '--', ...args))), args);
    assert.deepEqual(['a', 'b', 'c'].map(name => exists(`${root}/${name}`)), [false, false, false]);
}));

test('variables that point Git elsewhere are not passed on', () => {
    const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'];
    const code = `process.stdout.write(JSON.stringify(${JSON.stringify(names)}.map(name => process.env[name] ?? null)))`;
    names.forEach(name => {
        process.env[name] = '/elsewhere';
    });
    try {
        assert.deepEqual(JSON.parse(output(node(code))), [null, null, null, null]);
    } finally {
        names.forEach(name => delete process.env[name]);
    }
});

test('a failure keeps its status and its words, and long output is whole', () => {
    const failing = node("process.stdout.write('out'); process.stderr.write('why'); process.exitCode = 3");
    assert.deepEqual(run(failing), {status: 3, stdout: 'out', stderr: 'why'});
    assert.throws(() => output(failing), /failed: why/);
    assert.equal(output(node("process.stdout.write('x'.repeat(5000000))")).length, 5000000);
    // Nothing waits for an answer from the keyboard.
    assert.equal(output(node("process.stdin.on('data', () => {}).on('end', () => process.stdout.write('end'))")), 'end');
});

test('a program that is not installed is an error', () => withFolder(root => {
    assert.throws(() => run(['mitoshi-no-such-program']), /mitoshi-no-such-program is not installed/);
    assert.throws(() => run([`${root}/mitoshi-no-such-program`]), /could not be run/);
}));

test('programs are found in full paths only, never from the current folder', () => {
    const name = process.platform === 'win32' ? 'mitoshi-tool.exe' : 'mitoshi-tool';
    const folder = mkdtempSync(join(process.cwd(), 'mitoshi-test-'));
    try {
        copyFileSync(process.execPath, join(folder, name));

        assert.equal(findProgram('mitoshi-tool', [basename(folder), '', '.'].join(delimiter)), null);
        assert.equal(findProgram('mitoshi-tool', ['', folder].join(delimiter)), join(folder, name));
    } finally {
        rmSync(folder, {recursive: true});
    }
});

test('commands run at the same time and answer in order, one that cannot start included', () => {
    const wait = (ms, text) => ({argv: node(`setTimeout(() => process.stdout.write('${text}'), ${ms})`)});

    const results = runAll([wait(300, 'slow'), {argv: ['mitoshi-no-such-program']}, wait(0, 'quick')]);

    assert.deepEqual(results.map(({status, stdout}) => [status, stdout]), [[0, 'slow'], [-1, ''], [0, 'quick']]);
    assert.match(results[1].stderr, /not installed/);
    assert.deepEqual(runAll([]), []);
});

test('an item has the same id as in the GNOME engine', () => {
    // From extension/engine/adapters/identity.js.
    assert.equal(findingId('leftover', '/home/user/projekt š', 4096, ['a', null], {b: true}), 'leftover:72adf058e908895e94d5e3f6de17cc799bf5f8e702a50c388e76ac05e8cc613a');
});
