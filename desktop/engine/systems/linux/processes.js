import {readdirSync, readFileSync, readlinkSync} from 'node:fs';
import process from 'node:process';

import {startedBy} from '../../../../extension/engine/domain/processes.js';
import {ENGINE_VARIABLE} from '../../adapters/parallel.js';

/** A file under /proc, or nothing: processes end while we look, and other users' are closed to us. */
export function read(path) {
    try {
        return readFileSync(path, 'utf8');
    } catch {
        return '';
    }
}

// Where a link under /proc points.
function linkTarget(path) {
    try {
        return readlinkSync(path);
    } catch {
        return null;
    }
}

// A process's parent, or 0 once it has ended.
function parentOf(pid) {
    const stat = read(`/proc/${pid}/stat`);
    // The program's name comes first, in brackets, and may hold spaces and brackets.
    const [, parent] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return Number(parent) || 0;
}

/**
 * The engine whose helpers are Mitoshi's own. An engine that scans with every
 * cleaner at once starts one engine for each and names itself in
 * ENGINE_VARIABLE; that is believed only from the engine's own parent.
 */
export function engineProcess() {
    const claimed = Number(process.env[ENGINE_VARIABLE]);
    return claimed > 0 && claimed === process.ppid ? process.ppid : process.pid;
}

/**
 * Every process but Mitoshi's own: this one and, when `engine` is given, that
 * engine and all it started, such as a `git` of a scan running alongside.
 */
export function processIds(engine = null) {
    const ids = readdirSync('/proc').map(Number).filter(pid => Number.isInteger(pid) && pid !== process.pid);
    if (engine === null)
        return ids;

    const parents = new Map([process.pid, ...ids].map(pid => [pid, parentOf(pid)]));
    return ids.filter(pid => !startedBy(pid, engine, parents));
}

const commandLine = pid => read(`/proc/${pid}/cmdline`).split('\0');

/** The arguments of each running process but Mitoshi's own. */
export function processCommands(engine = null) {
    return processIds(engine).map(pid => commandLine(pid).filter(argument => argument !== ''));
}

/** The files and folders that running processes, but Mitoshi's own, hold open. */
export function openPaths(engine = null) {
    return processIds(engine).flatMap(pid => {
        try {
            return readdirSync(`/proc/${pid}/fd`)
                .map(descriptor => linkTarget(`/proc/${pid}/fd/${descriptor}`))
                .filter(target => target !== null);
        } catch {
            // Ended meanwhile, or another user's process.
            return [];
        }
    });
}

/**
 * The folders and arguments of the processes running now, but Mitoshi's own.
 *
 * @param {number|null} [engine] see processIds
 * @returns {string[]}
 */
export function processPaths(engine = null) {
    return processIds(engine).flatMap(pid => {
        const directory = linkTarget(`/proc/${pid}/cwd`);
        // `--root=/path` names a folder as much as `/path` does.
        const named = commandLine(pid).map(argument => argument.slice(argument.indexOf('=') + 1));
        return directory === null ? named : [directory, ...named];
    });
}
