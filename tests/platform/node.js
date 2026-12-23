// What the tests need from the system, with Node.js. platform/gjs.js has the same for GJS.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {
    closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, statSync,
    symlinkSync, writeFileSync,
} from 'node:fs';
import {availableParallelism, tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import process from 'node:process';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

export const ownId = () => process.pid;
export const ownUser = () => process.getuid();
export const processors = () => availableParallelism();
export const seconds = () => performance.now() / 1000;

export const variable = name => process.env[name];
export const setVariable = (name, value) => {
    process.env[name] = value;
};

export const sleep = ms => wait(ms);

/** The path of a file, named from the module at `base`. */
export const fileFrom = (base, relative) => fileURLToPath(new URL(relative, base));

// Without links, as macOS keeps its temporary folder behind one, and with `/` on Windows too.
export function temporaryFolder() {
    const path = realpathSync.native(mkdtempSync(join(tmpdir(), 'mitoshi-test-')));
    return process.platform === 'win32' ? path.replaceAll('\\', '/') : path;
}
export const removeAll = path => rmSync(path, {recursive: true, force: true, maxRetries: 5});
export const makeFolder = path => mkdirSync(path, {recursive: true});
export const exists = path => existsSync(path);
export const read = path => readFileSync(path, 'utf8');
// Windows lets everyone make a junction, which only leads to folders.
export const link = (path, target) =>
    symlinkSync(target, path, statSync(target, {throwIfNoEntry: false})?.isDirectory() ? 'junction' : 'file');

export function write(path, text) {
    makeFolder(dirname(path));
    writeFileSync(path, text);
}

export function startProgram([program, ...args], {cwd, stdin} = {}) {
    const input = stdin ? openSync(stdin, 'r') : 'ignore';
    const child = spawn(program, args, {cwd, stdio: [input, 'ignore', 'ignore']});
    if (stdin)
        closeSync(input);
    return {
        pid: child.pid,
        async stop() {
            const ended = once(child, 'exit');
            child.kill('SIGKILL');
            await ended;
        },
    };
}
