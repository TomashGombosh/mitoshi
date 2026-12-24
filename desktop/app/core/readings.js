import {statfs} from 'node:fs/promises';
import {cpus, freemem, homedir, totalmem} from 'node:os';
import {performance} from 'node:perf_hooks';
import process from 'node:process';

import {createMeters} from '../../../extension/monitor/meters.js';

// The meters read what Linux prints, so the other systems' figures are written that way.

/** Processor times as in /proc/stat, from what `os.cpus()` returns. */
export function processorText(processors, platform = process.platform) {
    const total = name => processors.reduce((sum, {times}) => sum + times[name], 0);
    // Windows counts interrupts as system time already.
    const interrupts = platform === 'win32' ? 0 : total('irq');
    return `cpu  ${total('user')} ${total('nice')} ${total('sys')} ${total('idle')} 0 ${interrupts} 0 0\n`;
}

/** Memory as in /proc/meminfo. Throws where the system's figure would mislead. */
export function memoryText({total, free}, platform = process.platform) {
    // macOS keeps files in all the memory it can spare and does not count that as free:
    // the wolf would howl all day. Unknown is better than wrong.
    if (platform === 'darwin')
        throw new Error('Mitoshi cannot measure memory on macOS yet');
    const kilobytes = bytes => Math.floor(bytes / 1024);
    return `MemTotal: ${kilobytes(total)} kB\nMemAvailable: ${kilobytes(free)} kB\n`;
}

/** The disks to measure: the one with the home folder and, on Windows, the one with the system. */
export function disksOn(platform = process.platform, env = process.env, home = homedir()) {
    return platform === 'win32' ? [...new Set([home, `${env.SystemDrive ?? 'C:'}\\`])] : [home];
}

export async function diskOf(path) {
    const {bsize, blocks, bfree, bavail} = await statfs(path);
    const usedBytes = (blocks - bfree) * bsize;
    const freeBytes = bavail * bsize;
    if (!usedBytes && !freeBytes)
        throw new Error('Disk capacity unavailable');
    return {path, usedBytes, freeBytes, usedPercent: 100 * usedBytes / (usedBytes + freeBytes)};
}

export const systemMeters = () => createMeters({
    disks: disksOn(),
    processor: () => processorText(cpus()),
    memory: () => memoryText({total: totalmem(), free: freemem()}),
    disk: diskOf,
    now: () => performance.now() / 1000,
});
