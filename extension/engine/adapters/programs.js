import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {programName} from '../domain/programs.js';
import {output} from './run.js';

function read(path) {
    // Processes end while we look.
    try {
        const [, contents] = GLib.file_get_contents(path);
        return new TextDecoder().decode(contents);
    } catch {
        return null;
    }
}

function processIds() {
    const own = new Gio.Credentials().get_unix_pid();
    const entries = Gio.File.new_for_path('/proc')
        .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    const ids = [];
    let info;
    while ((info = entries.next_file(null)) !== null) {
        const pid = Number(info.get_name());
        if (Number.isInteger(pid) && pid !== own)
            ids.push(pid);
    }
    return ids;
}

/** Bytes in a memory page. */
export const pageSize = () => Number(output(['getconf', 'PAGESIZE']));

/**
 * The processor time and memory of every process but this one.
 *
 * @param {number} page bytes in a memory page
 * @returns {import('../domain/programs.js').Snapshot}
 */
export function snapshot(page) {
    const [cpu] = read('/proc/stat').split('\n');
    // Every field of the first line, as in the processes' own times.
    const total = cpu.trim().split(/\s+/).slice(1, 9).map(Number).reduce((sum, value) => sum + value, 0);

    const processes = new Map();
    for (const pid of processIds()) {
        const stat = read(`/proc/${pid}/stat`);
        const statm = read(`/proc/${pid}/statm`);
        if (stat === null || statm === null)
            continue;
        // The kernel's name comes first, in brackets, and may hold spaces and brackets.
        const close = stat.lastIndexOf(')');
        const fields = stat.slice(close + 2).split(' ');
        const [, resident, shared] = statm.split(' ').map(Number);
        const [firstArgument = ''] = (read(`/proc/${pid}/cmdline`) ?? '').split('\0');
        processes.set(pid, {
            start: Number(fields[19]),
            ticks: Number(fields[11]) + Number(fields[12]),
            name: programName(firstArgument, stat.slice(stat.indexOf('(') + 1, close)),
            // Memory of its own, as GNOME System Monitor counts it; shared files are left out.
            memoryBytes: Math.max(0, resident - shared) * page,
        });
    }
    return {total, processes};
}
