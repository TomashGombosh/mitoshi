import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

function read(path) {
    const [, contents] = GLib.file_get_contents(path);
    return new TextDecoder().decode(contents);
}

// A reading that cannot be taken is unknown, never zero.
function attempt(take) {
    try {
        return take();
    } catch {
        return null;
    }
}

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

/** Used and free bytes of the disk holding `path`, counted as `df` does. */
export function diskOf(path) {
    const info = Gio.File.new_for_path(path)
        .query_filesystem_info('filesystem::used,filesystem::free', null);
    const usedBytes = info.get_attribute_uint64('filesystem::used');
    const freeBytes = info.get_attribute_uint64('filesystem::free');
    return {path, usedBytes, freeBytes, usedPercent: 100 * usedBytes / (usedBytes + freeBytes)};
}

/**
 * Takes readings for the wolf's mood. The processor reading covers the time
 * since the previous one, so the first is unknown.
 *
 * @param {object} sources
 * @param {string[]} sources.disks folders whose disks to watch; the fullest counts
 * @param {() => string} [sources.processor] the text of /proc/stat
 * @param {() => string} [sources.memory] the text of /proc/meminfo
 * @param {(path: string) => object} [sources.disk]
 * @param {() => number} [sources.now] seconds on a clock that only moves forward
 */
export function createMeters({
    disks,
    processor = () => read('/proc/stat'),
    memory = () => read('/proc/meminfo'),
    disk = diskOf,
    now = () => GLib.get_monotonic_time() / 1e6,
}) {
    let previous = null;
    return {
        read() {
            const times = attempt(() => processorTimes(processor()));
            const elapsed = times && previous ? times.total - previous.total : 0;
            const cpu = elapsed > 0 ? 100 * (times.busy - previous.busy) / elapsed : null;
            previous = times;

            const memoryNow = attempt(() => memoryFrom(memory()));
            const fullest = disks.map(path => attempt(() => disk(path)))
                .filter(Boolean)
                .sort((a, b) => b.usedPercent - a.usedPercent)[0] ?? null;
            return {
                at: now(),
                cpu,
                memoryAvailable: memoryNow && 100 * memoryNow.availableBytes / memoryNow.totalBytes,
                diskUsed: fullest?.usedPercent ?? null,
                memory: memoryNow,
                disk: fullest,
            };
        },
    };
}
