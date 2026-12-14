import GLib from 'gi://GLib';

import {createMeters, diskOf, memoryFrom, processorTimes} from '../../extension/monitor/meters.js';
import {assertEqual, test} from '../harness.js';

const stat = (busy, idle) => `cpu  ${busy} 0 0 ${idle} 0 0 0 0 0 0\ncpu0 1 2 3 4\nintr 5\n`;
const meminfo = (total, available) =>
    `MemTotal:       ${total} kB\nMemFree:          1000 kB\nMemAvailable:   ${available} kB\n`;

test('processor time counts waiting for the disk as idle', () => {
    assertEqual(processorTimes('cpu  10 2 3 50 5 1 1 1 7 0\ncpu0 1 1 1 1\n'), {busy: 18, total: 73});
    assertEqual(processorTimes('cpu  10 2 3 50\n'), {busy: 15, total: 65});
});

test('memory is read in bytes', () => {
    assertEqual(memoryFrom(meminfo(2000, 500)), {totalBytes: 2048000, availableBytes: 512000});
});

test('the processor reading covers the time since the previous one', () => {
    const texts = [stat(100, 900), stat(150, 1000), stat(150, 1000)];
    const meters = createMeters({
        disks: [],
        processor: () => texts.shift(),
        memory: () => meminfo(1000, 250),
        now: () => 7,
    });

    const readings = [meters.read(), meters.read(), meters.read()];

    assertEqual(readings.map(reading => reading.cpu), [null, 100 * 50 / 150, null]);
    assertEqual(readings[0].memoryAvailable, 25);
    assertEqual(readings[0].at, 7);
});

test('the fullest disk counts', () => {
    const disks = {'/home/me': {usedBytes: 60, freeBytes: 40}, '/': {usedBytes: 85, freeBytes: 15}};
    const meters = createMeters({
        disks: Object.keys(disks),
        processor: () => stat(1, 1),
        memory: () => meminfo(1000, 250),
        disk: path => ({path, ...disks[path], usedPercent: disks[path].usedBytes}),
    });

    const reading = meters.read();

    assertEqual([reading.diskUsed, reading.disk.path], [85, '/']);
});

test('a reading that cannot be taken is unknown, not zero', () => {
    const meters = createMeters({
        disks: ['/nowhere'],
        processor: () => 'nothing useful',
        memory: () => {
            throw new Error('unreadable');
        },
        disk: () => {
            throw new Error('unmounted');
        },
    });
    meters.read();

    const reading = meters.read();

    assertEqual([reading.cpu, reading.memoryAvailable, reading.diskUsed, reading.disk],
        [null, null, null, null]);
});

test('this computer can be read, as df counts it', () => {
    const meters = createMeters({disks: [GLib.get_home_dir()]});
    meters.read();
    GLib.usleep(200000);

    const reading = meters.read();
    const {usedBytes, freeBytes, usedPercent} = diskOf(GLib.get_home_dir());

    for (const value of [reading.cpu, reading.memoryAvailable, reading.diskUsed])
        assertEqual(value >= 0 && value <= 100, true);
    assertEqual(usedPercent, 100 * usedBytes / (usedBytes + freeBytes));
});
