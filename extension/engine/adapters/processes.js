import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {startedBy} from '../domain/processes.js';

/** Tells an engine which engine started it, so that their helpers count as Mitoshi's. */
export const ENGINE_VARIABLE = 'MITOSHI_ENGINE_PID';

/** A file under /proc, or nothing: processes end while we look, and other users' are closed to us. */
export function read(path) {
    try {
        const [, contents] = GLib.file_get_contents(path);
        return new TextDecoder().decode(contents);
    } catch {
        return '';
    }
}

// Where a link under /proc points.
function linkTarget(path) {
    try {
        return GLib.file_read_link(path);
    } catch {
        return null;
    }
}

const ownId = () => new Gio.Credentials().get_unix_pid();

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
    const own = ownId();
    const parent = parentOf(own);
    const claimed = Number(GLib.getenv(ENGINE_VARIABLE));
    return claimed > 0 && claimed === parent ? parent : own;
}

/**
 * Every process but Mitoshi's own: this one and, when `engine` is given, that
 * engine and all it started, such as a `du` of a scan running alongside.
 */
export function processIds(engine = null) {
    const own = ownId();
    const entries = Gio.File.new_for_path('/proc')
        .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    const ids = [];
    let info;
    while ((info = entries.next_file(null)) !== null) {
        const pid = Number(info.get_name());
        if (Number.isInteger(pid) && pid !== own)
            ids.push(pid);
    }
    if (engine === null)
        return ids;

    const parents = new Map([own, ...ids].map(pid => [pid, parentOf(pid)]));
    return ids.filter(pid => !startedBy(pid, engine, parents));
}

const commandLine = pid => read(`/proc/${pid}/cmdline`).split('\0');

/** The arguments of each running process but Mitoshi's own. */
export function processCommands(engine = null) {
    return processIds(engine).map(pid => commandLine(pid).filter(argument => argument !== ''));
}

/** The files and folders that running processes, but Mitoshi's own, hold open. */
export function openPaths(engine = null) {
    const paths = [];
    for (const pid of processIds(engine)) {
        try {
            const descriptors = Gio.File.new_for_path(`/proc/${pid}/fd`)
                .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
            let info;
            while ((info = descriptors.next_file(null)) !== null) {
                const target = linkTarget(`/proc/${pid}/fd/${info.get_name()}`);
                if (target !== null)
                    paths.push(target);
            }
        } catch {
            // Ended meanwhile, or another user's process.
        }
    }
    return paths;
}

/**
 * The folders and arguments of the processes running now, but Mitoshi's own.
 *
 * @param {number|null} [engine] see processIds
 * @returns {string[]}
 */
export function processPaths(engine = null) {
    const paths = [];
    for (const pid of processIds(engine)) {
        const directory = linkTarget(`/proc/${pid}/cwd`);
        if (directory !== null)
            paths.push(directory);
        for (const argument of commandLine(pid))
            // `--root=/path` names a folder as much as `/path` does.
            paths.push(argument.slice(argument.indexOf('=') + 1));
    }
    return paths;
}
