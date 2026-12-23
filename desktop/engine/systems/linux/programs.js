import {setTimeout as wait} from 'node:timers/promises';

import {busiestPrograms, programName} from '../../../../extension/engine/domain/programs.js';
import {output} from '../../adapters/run.js';
import {processIds, read} from './processes.js';

// Bytes in a memory page.
const pageSize = () => Number(output(['getconf', 'PAGESIZE']));

/**
 * The processor time and memory of every process but this one.
 *
 * @param {number} page bytes in a memory page
 * @returns {import('../../../../extension/engine/domain/programs.js').Snapshot}
 */
function snapshot(page) {
    const [cpu] = read('/proc/stat').split('\n');
    // Every field of the first line, as in the processes' own times.
    const total = cpu.trim().split(/\s+/).slice(1, 9).map(Number).reduce((sum, value) => sum + value, 0);

    const processes = new Map();
    for (const pid of processIds()) {
        const stat = read(`/proc/${pid}/stat`);
        const statm = read(`/proc/${pid}/statm`);
        if (stat === '' || statm === '')
            continue;
        // The kernel's name comes first, in brackets, and may hold spaces and brackets.
        const close = stat.lastIndexOf(')');
        const fields = stat.slice(close + 2).split(' ');
        const [, resident, shared] = statm.split(' ').map(Number);
        const [firstArgument = ''] = read(`/proc/${pid}/cmdline`).split('\0');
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

/** The programs using the most processor over one second, and the most memory. */
export async function programs() {
    const page = pageSize();
    const before = snapshot(page);
    await wait(1000);
    return busiestPrograms(before, snapshot(page));
}
