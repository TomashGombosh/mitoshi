/**
 * The name a process is listed under: its program file, so that the many
 * processes of a browser or editor count together.
 *
 * @param {string} firstArgument the process's first argument, which programs may rewrite
 * @param {string} kernelName the short name the kernel keeps
 */
export function programName(firstArgument, kernelName) {
    // `sshd: user@pts/0`, `-bash`, `/opt/google/chrome/chrome --type=renderer`
    const word = firstArgument.trim().split(/\s/)[0];
    const name = word.slice(word.lastIndexOf('/') + 1).replace(/^-+|:+$/g, '');
    return name || kernelName;
}

/**
 * @typedef {object} Snapshot
 * @property {number} total processor time of the whole computer so far
 * @property {Map<number, {start: number, ticks: number, name: string, memoryBytes: number}>} processes
 */

const add = (totals, name, value) => {
    const entry = totals.get(name) ?? {name, value: 0, processes: 0};
    entry.value += value;
    entry.processes += 1;
    totals.set(name, entry);
};

const top = (totals, limit) => [...totals.values()]
    .filter(entry => entry.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .slice(0, limit);

/**
 * The programs that used the most processor between two snapshots, as a share
 * of the whole computer, and those using the most memory at the second.
 *
 * @param {Snapshot} before
 * @param {Snapshot} after
 */
export function busiestPrograms(before, after, limit = 5) {
    const elapsed = after.total - before.total;
    const processor = new Map();
    const memory = new Map();
    for (const [pid, process] of after.processes) {
        add(memory, process.name, process.memoryBytes);
        const earlier = before.processes.get(pid);
        // A process that started meanwhile may have been given a used number.
        if (earlier?.start === process.start && elapsed > 0)
            add(processor, process.name, 100 * (process.ticks - earlier.ticks) / elapsed);
    }
    return {
        cpu: top(processor, limit).map(({name, value, processes}) => ({name, percent: value, processes})),
        memory: top(memory, limit).map(({name, value, processes}) => ({name, bytes: value, processes})),
    };
}
