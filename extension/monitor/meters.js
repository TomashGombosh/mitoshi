/** Busy and total processor time so far, from the text of /proc/stat. */
export function processorTimes(text) {
    const line = text.split('\n').find(row => row.startsWith('cpu '));
    // user nice system idle iowait irq softirq steal; guest time is already in user.
    const [user, nice, system, idle, iowait = 0, irq = 0, softirq = 0, steal = 0] =
        line.trim().split(/\s+/).slice(1, 9).map(Number);
    const waiting = idle + iowait;
    const total = user + nice + system + waiting + irq + softirq + steal;
    if (!Number.isFinite(total))
        throw new Error('Unexpected /proc/stat');
    return {busy: total - waiting, total};
}

/** Total and available memory in bytes, from the text of /proc/meminfo. */
export function memoryFrom(text) {
    const kilobytes = name => {
        const match = text.match(new RegExp(`^${name}:\\s+(\\d+) kB$`, 'm'));
        if (!match)
            throw new Error(`No ${name} in /proc/meminfo`);
        return Number(match[1]) * 1024;
    };
    return {totalBytes: kilobytes('MemTotal'), availableBytes: kilobytes('MemAvailable')};
}

// A source that fails is unknown, never zero.
async function attempt(take) {
    try {
        return await take();
    } catch {
        return null;
    }
}

/** Take at most one sample at a time. The first sample has no CPU baseline. */
export function createMeters({disks, processor, memory, disk, now}) {
    let previous = null;
    let pending = false;
    return {
        async read() {
            if (pending)
                return null;
            pending = true;
            try {
                const [times, memoryNow, ...volumes] = await Promise.all([
                    attempt(async () => processorTimes(await processor())),
                    attempt(async () => memoryFrom(await memory())),
                    ...disks.map(path => attempt(() => disk(path))),
                ]);
                const elapsed = times && previous ? times.total - previous.total : 0;
                const cpu = elapsed > 0 ? 100 * (times.busy - previous.busy) / elapsed : null;
                previous = times;
                const fullest = volumes.filter(Boolean).sort((a, b) => b.usedPercent - a.usedPercent)[0];
                return {
                    at: now(),
                    cpu,
                    memoryAvailable: memoryNow && 100 * memoryNow.availableBytes / memoryNow.totalBytes,
                    diskUsed: fullest?.usedPercent ?? null,
                    memory: memoryNow,
                    disk: fullest ?? null,
                };
            } finally {
                pending = false;
            }
        },
    };
}
