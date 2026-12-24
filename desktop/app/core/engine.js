import {spawn} from 'node:child_process';
import {constants, setPriority} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';
import {createInterface} from 'node:readline';

const isWindows = process.platform === 'win32';

/**
 * How to run a script with the Node.js inside Electron. Without the last variable
 * Electron shows every program with an `.asar` file as a folder of its own, and the
 * engine would look and remove inside it instead of taking it as the file it is.
 */
export const nodeCommand = script => ({
    file: process.execPath,
    args: [script],
    env: {ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1'},
});

// The engine starts others, one for each check. They have to end with it.
function endAll(child) {
    // It never started, or has ended.
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null)
        return;
    if (isWindows) {
        spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
            ['/pid', String(child.pid), '/t', '/f'], {stdio: 'ignore', windowsHide: true})
            .on('error', () => child.kill());
        return;
    }
    try {
        process.kill(-child.pid, 'SIGKILL');
    } catch {
        // It ended by itself just now.
    }
}

/**
 * Runs the engine and hands over each line of JSON it prints as it comes.
 *
 * @param {{file: string, args: string[], env?: Object<string, string>}} command
 * @param {(value: object) => void} onLine
 * @param {{lowPriority?: boolean}} [options]
 * @returns {{done: Promise<void>, stop: () => void}} `done` fails if the engine
 *     cannot start, fails, is stopped, or prints something that is not JSON
 */
export function engineLines({file, args, env}, onLine, {lowPriority = false} = {}) {
    let stopped = false;
    let unreadable = null;
    const said = [];
    // In a group of its own: ending it ends what it started, and Ctrl+C in a terminal
    // that runs the app does not reach a cleanup. On Windows that would open a console.
    const child = spawn(file, args, {
        env: {...process.env, ...env},
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: !isWindows,
        windowsHide: true,
    });
    if (lowPriority && child.pid !== undefined) {
        try {
            // What it starts gets the same priority.
            setPriority(child.pid, constants.priority.PRIORITY_LOW);
        } catch {
            // It has ended already, or the system does not allow it.
        }
    }
    createInterface({input: child.stdout}).on('line', text => {
        try {
            if (!stopped && text.trim() !== '')
                onLine(JSON.parse(text));
        } catch (error) {
            // Keep reading, so the engine is never left waiting on a full pipe.
            unreadable ??= error;
        }
    });
    createInterface({input: child.stderr}).on('line', text => said.push(text));

    const done = new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', code => {
            if (stopped)
                reject(new Error('Stopped'));
            else if (code !== 0)
                reject(new Error(said.join('\n').trim() || 'The engine stopped'));
            else if (unreadable)
                reject(unreadable);
            else
                resolve();
        });
    });
    return {
        done,
        stop() {
            stopped = true;
            endAll(child);
        },
    };
}

/** The engine's commands. The app hands over ids, never paths. */
export function appEngine(command, run = engineLines) {
    const start = (args, onLine, options) => run({...command, args: [...command.args, ...args]}, onLine, options);
    // For a command that answers with one line.
    const ask = (...args) => {
        let answer;
        const running = start(args, value => {
            answer = value;
        });
        const result = running.done.then(() => {
            if (!answer)
                throw new Error('The engine returned nothing');
            return answer;
        });
        return {result, stop: () => running.stop()};
    };
    return {
        scan: (background, onReport) => start(['scan', '--each'], onReport, {lowPriority: background}),
        // Without a way to stop it: half a removal is worse than all of it.
        clean: (ids, onProgress) => ({done: start(['clean', '--each', ...ids], onProgress).done}),
        programs: () => ask('programs'),
        suggest: () => ask('suggest').result.then(({folders}) => folders),
    };
}
