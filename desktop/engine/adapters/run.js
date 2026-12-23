import {spawn, spawnSync} from 'node:child_process';
import {accessSync, constants, statSync} from 'node:fs';
import {delimiter, isAbsolute, join} from 'node:path';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

// These would point Git at another repository than the one asked for.
const REDIRECTS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'];
// Windows starts nothing else without a shell.
const ENDINGS = process.platform === 'win32' ? ['.exe', '.com'] : [''];

/** The full path of a program, or null when it is not installed. */
export function findProgram(name, path = process.env.PATH ?? '') {
    const isProgram = file => {
        try {
            accessSync(file, constants.X_OK);
            return statSync(file).isFile();
        } catch {
            return false;
        }
    };
    // Anything else counts from the current folder, which can be anyone's repository.
    return path.split(delimiter).filter(folder => isAbsolute(folder))
        .flatMap(folder => ENDINGS.map(ending => join(folder, `${name}${ending}`)))
        .find(isProgram) ?? null;
}

// Arguments are passed as a list, and never to a shell.
function prepare([program, ...args], {cwd, env = {}} = {}) {
    const kept = Object.entries(process.env).filter(([name]) => !REDIRECTS.includes(name.toUpperCase()));
    const variables = {...Object.fromEntries(kept), ...env};
    // Found here, because Windows would look in the current folder first.
    const file = /[\\/]/.test(program) ? program : findProgram(program, variables.PATH ?? process.env.PATH);
    if (file === null)
        throw new Error(`${program} is not installed`);
    return [file, args, {cwd, env: variables, shell: false, windowsHide: true}];
}

const failure = (program, error) => new Error(`${program} could not be run: ${error.message}`, {cause: error});

/**
 * Starts a program and returns at once. The promise fails only if the program
 * cannot be started.
 *
 * @param {string[]} argv
 * @param {{cwd?: string, env?: Object<string, string>}} [options]
 * @returns {Promise<{status: number, stdout: string, stderr: string}>}
 */
export async function start(argv, options) {
    const [file, args, settings] = prepare(argv, options);
    const child = spawn(file, args, {...settings, stdio: ['ignore', 'pipe', 'pipe']});
    const read = stream => {
        const said = [];
        stream.setEncoding('utf8').on('data', part => said.push(part));
        return said;
    };
    const [stdout, stderr] = [child.stdout, child.stderr].map(read);
    const status = await new Promise((resolve, reject) => {
        child.on('error', error => reject(failure(argv[0], error)));
        child.on('close', resolve);
    });
    // Null when a signal ended it.
    return {status: status ?? -1, stdout: stdout.join(''), stderr: stderr.join('')};
}

/**
 * Runs a program and returns its output.
 *
 * @returns {{status: number, stdout: string, stderr: string}}
 */
export function run(argv, {input, ...options} = {}) {
    const [file, args, settings] = prepare(argv, options);
    const {error, status, stdout, stderr} = spawnSync(file, args, {
        ...settings,
        encoding: 'utf8',
        input,
        // Without this, more than a megabyte of output is cut off.
        maxBuffer: Infinity,
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    if (error)
        throw failure(argv[0], error);
    return {status: status ?? -1, stdout, stderr};
}

/** Like run, but a failure is an error. */
export function output(argv, options) {
    const result = run(argv, options);
    if (result.status !== 0)
        throw new Error(`${argv[0]} failed: ${result.stderr.trim()}`);
    return result.stdout;
}

/**
 * Runs the commands at the same time, at most `limit` at once, and returns
 * their results in the same order.
 *
 * The cleaners wait for the answer, and Node.js cannot wait for several
 * programs without giving up its turn. So a Node.js of its own runs them.
 *
 * @param {Array<{argv: string[], cwd?: string}>} commands
 */
export function runAll(commands, {limit = 8} = {}) {
    if (commands.length === 0)
        return [];
    const together = fileURLToPath(new URL('../together.js', import.meta.url));
    return JSON.parse(output([process.execPath, together], {input: JSON.stringify({commands, limit})}));
}
