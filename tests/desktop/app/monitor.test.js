// What the app measures, when it scans without being asked, and when it tells.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';

import {BackgroundScans} from '../../../desktop/app/core/background.js';
import {Notices} from '../../../desktop/app/core/notices.js';
import {panelPlace} from '../../../desktop/app/core/place.js';
import {diskOf, disksOn, memoryText, processorText, systemMeters} from '../../../desktop/app/core/readings.js';
import {ScanStore} from '../../../desktop/app/core/scan-store.js';
import {percent, size} from '../../../desktop/app/core/size.js';
import {createMeters} from '../../../extension/monitor/meters.js';
import {SCHEDULE} from '../../../extension/monitor/schedule.js';
import {Advice} from '../../../extension/panel/advice.js';
import {SCAN} from '../../app/findings.js';

const onWindows = process.platform === 'win32';

async function withFolder(use) {
    const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'mitoshi-monitor-')));
    try {
        return await use(folder);
    } finally {
        rmSync(folder, {recursive: true, force: true, maxRetries: 5});
    }
}

// ----- Readings -----

const processors = [
    {times: {user: 100, nice: 1, sys: 50, idle: 800, irq: 9}},
    {times: {user: 200, nice: 2, sys: 60, idle: 700, irq: 11}},
];

test('the meters get figures in the form they already read', async () => {
    assert.equal(processorText(processors, 'darwin'), 'cpu  300 3 110 1500 0 20 0 0\n');
    // Windows counts interrupts as system time already.
    assert.equal(processorText(processors, 'win32'), 'cpu  300 3 110 1500 0 0 0 0\n');
    assert.equal(memoryText({total: 16 * 1024 ** 3, free: 4 * 1024 ** 3}, 'win32'),
        'MemTotal: 16777216 kB\nMemAvailable: 4194304 kB\n');

    let at = 0;
    const later = processors.map(({times}) => ({times: {...times, user: times.user + 50, idle: times.idle + 150}}));
    const samples = [processors, later];
    const meters = createMeters({
        disks: ['/'],
        processor: () => processorText(samples.shift(), 'win32'),
        memory: () => memoryText({total: 16e9, free: 4e9}, 'win32'),
        disk: async () => ({usedBytes: 9, freeBytes: 1, usedPercent: 90}),
        now: () => at++,
    });
    assert.equal((await meters.read()).cpu, null);
    const reading = await meters.read();
    assert.equal(reading.cpu, 25);
    assert.equal(reading.memoryAvailable, 25);
    assert.equal(reading.diskUsed, 90);
});

test('memory is unknown on macOS, where the system\'s figure would make the wolf howl all day', async () => {
    assert.throws(() => memoryText({total: 16e9, free: 0.06e9}, 'darwin'), /cannot measure memory on macOS yet/);
    const meters = createMeters({
        disks: [],
        processor: () => processorText(processors, 'darwin'),
        memory: () => memoryText({total: 16e9, free: 0.06e9}, 'darwin'),
        disk: diskOf,
        now: () => 0,
    });
    const reading = await meters.read();
    assert.equal(reading.memoryAvailable, null);
    assert.equal(reading.memory, null);
});

test('the disks measured are the one with the home folder and, on Windows, the one with the system', () => {
    assert.deepEqual(disksOn('darwin', {}, '/Users/me'), ['/Users/me']);
    assert.deepEqual(disksOn('win32', {SystemDrive: 'C:'}, 'D:\\Users\\me'), ['D:\\Users\\me', 'C:\\']);
    assert.deepEqual(disksOn('win32', {}, 'C:\\'), ['C:\\']);
});

test('this computer can be measured', async () => {
    const disk = await diskOf(homedir());
    assert.ok(disk.usedBytes > 0 && disk.freeBytes > 0, JSON.stringify(disk));
    assert.ok(disk.usedPercent > 0 && disk.usedPercent < 100, JSON.stringify(disk));
    await assert.rejects(diskOf(join(homedir(), 'no-such-folder-for-mitoshi')));

    const reading = await systemMeters().read();
    assert.ok(disksOn().includes(reading.disk.path), reading.disk.path);
    assert.equal(reading.cpu, null, 'the first reading has nothing to compare with');
    if (process.platform === 'darwin')
        assert.equal(reading.memory, null);
    else
        assert.ok(reading.memoryAvailable > 0 && reading.memoryAvailable <= 100, JSON.stringify(reading));
});

// ----- The last scan -----

test('the last scan is kept for its owner only, and a file gone wrong is no scan', () => withFolder(async folder => {
    const path = join(folder, 'cache', 'last-scan.json');
    const store = new ScanStore(path);
    assert.equal(await store.load(), null);

    const advice = new Advice();
    SCAN.forEach(line => advice.add(line));
    advice.finish(1000);
    store.save(advice.snapshot());
    if (!onWindows)
        assert.equal(statSync(path).mode & 0o777, 0o600);
    const loaded = await store.load();
    assert.equal(loaded.finishedAt, 1000);
    assert.equal(loaded.lines.length, SCAN.length);

    for (const text of ['{"finishedAt": ', '[]', JSON.stringify({finishedAt: 'now', failure: null, lines: []})]) {
        writeFileSync(path, text);
        assert.equal(await store.load(), null, text);
    }
    store.clear();
    store.clear();
    assert.equal(await store.load(), null);
}));

test('a last scan that cannot be saved does not stop the app', () => withFolder(async folder => {
    // A file where its folder should be.
    writeFileSync(join(folder, 'cache'), '');
    const store = new ScanStore(join(folder, 'cache', 'last-scan.json'));
    store.save({finishedAt: 1, failure: null, lines: []});
    store.clear();
    assert.equal(await store.load(), null);
}));

// ----- Background checks -----

function background({finishedAt = null, scanning = false, busy = false, enabled = () => true, power = {}} = {}) {
    const all = {
        scans: [], now: 100_000, clock: 0, asked: 0,
        power: {onBattery: false, powerSaver: false, ...power},
    };
    all.scanner = {advice: {finishedAt}, scanning, scan: options => all.scans.push(options)};
    all.checks = new BackgroundScans({
        scanner: all.scanner,
        busy: () => busy,
        enabled: () => {
            all.asked++;
            return enabled();
        },
        power: all.power,
        now: () => all.now,
        clock: () => all.clock,
    });
    all.checks.destroy();
    return all;
}

test('a background check waits ten minutes after the start, then scans at low priority', () => {
    const all = background();
    assert.equal(all.checks.check(), 'just started');
    all.clock = SCHEDULE.firstAfterSeconds - 1;
    assert.equal(all.checks.check(), 'just started');
    assert.deepEqual(all.scans, []);
    all.clock = SCHEDULE.firstAfterSeconds;
    assert.equal(all.checks.check(), null);
    assert.deepEqual(all.scans, [{background: true}]);
});

test('it waits while busy, after a recent scan, on battery, in power saver and when turned off', () => {
    const due = options => {
        const all = background(options);
        all.clock = SCHEDULE.firstAfterSeconds;
        return all;
    };
    const reason = options => {
        const all = due(options);
        const why = all.checks.check();
        assert.equal(all.scans.length, why === null ? 1 : 0);
        return why;
    };
    assert.equal(reason({busy: true}), 'busy');
    assert.equal(reason({scanning: true}), 'busy');
    assert.equal(reason({finishedAt: 100_000 - SCHEDULE.everySeconds + 1}), 'checked recently');
    assert.equal(reason({finishedAt: 100_000 - SCHEDULE.everySeconds}), null);
    // A clock set back does not hold the checks off for ever.
    assert.equal(reason({finishedAt: 200_000}), null);
    assert.equal(reason({power: {onBattery: true}}), 'on battery');
    assert.equal(reason({power: {powerSaver: true}}), 'power saver');
    assert.equal(reason({enabled: () => false}), 'turned off');
    assert.equal(reason({enabled: () => {
        throw new Error('The settings file does not hold settings');
    }}), 'turned off');

    // The power is asked for at each check, not once.
    const all = due({power: {onBattery: true}});
    assert.equal(all.checks.check(), 'on battery');
    all.power.onBattery = false;
    assert.equal(all.checks.check(), null);
});

test('the settings file is read only when a scan is otherwise due', () => {
    const all = background({power: {onBattery: true}});
    all.checks.check();
    all.clock = SCHEDULE.firstAfterSeconds;
    all.checks.check();
    assert.equal(all.asked, 0);
    all.power.onBattery = false;
    all.checks.check();
    assert.equal(all.asked, 1);
});

// ----- Notices -----

const howling = {pose: 'howl', reasons: ['disk']};
const reading = {disk: {usedPercent: 95.2, freeBytes: 13e9}, memoryAvailable: 40, memory: {}};

function notices(folder, {cleanableBytes = 1.78e9} = {}) {
    const all = {shown: [], now: 1_000_000, path: join(folder, 'state', 'state.json')};
    const make = () => new Notices({path: all.path, show: notice => all.shown.push(notice),
        cleanableBytes: () => cleanableBytes, now: () => all.now});
    all.notices = make();
    // As after the app was started again.
    all.again = () => {
        all.notices = make();
    };
    return all;
}

test('only the howl is told, in the words of the extension', () => withFolder(folder => {
    const all = notices(folder);
    all.notices.consider('watch', {pose: 'guard', reasons: ['disk']}, reading);
    all.notices.consider('howl', howling, reading);
    assert.deepEqual(all.shown, []);

    all.notices.consider('guard', howling, reading);
    assert.deepEqual(all.shown, [{title: 'Disk nearly full',
        body: `Disk 95% used, ${size(13e9)} free. Mitoshi found ${size(1.78e9)} you can clean.`}]);
    if (!onWindows)
        assert.equal(statSync(all.path).mode & 0o777, 0o600);
}));

test('at most once a day, also after the app was started again', () => withFolder(folder => {
    const all = notices(folder);
    all.notices.consider('watch', howling, reading);
    all.now += 24 * 60 * 60 - 1;
    all.notices.consider('watch', howling, reading);
    all.again();
    all.notices.consider('watch', howling, reading);
    assert.equal(all.shown.length, 1);

    all.now += 1;
    all.notices.consider('watch', howling, reading);
    assert.equal(all.shown.length, 2);
}));

test('what else the file remembers is kept, and a file gone wrong counts as never told', () => withFolder(folder => {
    const all = notices(folder);
    mkdirSync(join(folder, 'state'));
    writeFileSync(all.path, '{"other": [1], "howlNotifiedAt": "yesterday"}');
    all.notices.consider('watch', howling, reading);
    assert.equal(all.shown.length, 1);
    assert.deepEqual(JSON.parse(readFileSync(all.path, 'utf8')), {other: [1], howlNotifiedAt: all.now});

    writeFileSync(all.path, 'not JSON');
    all.now += 24 * 60 * 60;
    all.notices.consider('watch', howling, reading);
    assert.equal(all.shown.length, 2);
}));

test('if the telling cannot be remembered he says nothing, rather than repeat himself all day', () => withFolder(folder => {
    const all = notices(folder);
    // A file where the folder should be.
    writeFileSync(join(folder, 'state'), '');
    all.notices.consider('watch', howling, reading);
    assert.deepEqual(all.shown, []);
}));

// ----- Where the panel goes -----

const AREA = {x: 0, y: 25, width: 1440, height: 875};
const SIZE = {width: 420, height: 480};
const inside = (place, area) => place.x >= area.x && place.y >= area.y &&
    place.x + place.width <= area.x + area.width && place.y + place.height <= area.y + area.height;

test('the panel hangs under an icon in the menu bar', () => {
    assert.deepEqual(panelPlace({x: 780, y: 0, width: 32, height: 24}, AREA, SIZE), {x: 586, y: 33, width: 420, height: 480});
    // At the right end it stays on the display.
    assert.deepEqual(panelPlace({x: 1420, y: 0, width: 20, height: 24}, AREA, SIZE), {x: 1012, y: 33, width: 420, height: 480});
});

test('on Windows it stands beside the taskbar, at whichever edge that is', () => {
    const icon = {width: 24, height: 24};
    const cases = {
        bottom: [{...icon, x: 1700, y: 1048}, {x: 0, y: 0, width: 1920, height: 1040}, {x: 1492, y: 552}],
        top: [{...icon, x: 1700, y: 8}, {x: 0, y: 40, width: 1920, height: 1040}, {x: 1492, y: 48}],
        left: [{...icon, x: 8, y: 900}, {x: 40, y: 0, width: 1880, height: 1080}, {x: 48, y: 592}],
        right: [{...icon, x: 1888, y: 900}, {x: 0, y: 0, width: 1880, height: 1080}, {x: 1452, y: 592}],
    };
    for (const [edge, [at, area, expected]] of Object.entries(cases)) {
        const place = panelPlace(at, area, SIZE);
        assert.deepEqual({x: place.x, y: place.y}, expected, edge);
        assert.ok(inside(place, area), edge);
    }
});

test('with an icon the system does not show, or a display too small, it still fits', () => {
    for (const icon of [{x: 0, y: 0, width: 0, height: 0}, {x: 700, y: 400, width: 16, height: 16},
        {x: -5000, y: 9000, width: 16, height: 16}]) {
        for (const area of [AREA, {x: -1920, y: 0, width: 1920, height: 1040}, {x: 0, y: 0, width: 800, height: 300}]) {
            const place = panelPlace(icon, area, SIZE);
            assert.ok(inside(place, area), JSON.stringify({icon, area, place}));
        }
    }
    assert.equal(panelPlace({x: 0, y: 0, width: 0, height: 0}, {x: 0, y: 0, width: 800, height: 300}, SIZE).height, 284);
});

// ----- Figures -----

test('amounts are written as GNOME writes them, so both panels show the same', () => {
    assert.deepEqual([0, 1, 999, 1000, 1500, 840e6, 1.78e9, 4.2e12, 3e15, 9e18].map(size),
        ['0 bytes', '1 byte', '999 bytes', '1.0\u00a0kB', '1.5\u00a0kB', '840.0\u00a0MB', '1.8\u00a0GB', '4.2\u00a0TB',
            '3.0\u00a0PB', '9000.0\u00a0PB']);
    assert.deepEqual([0, 0.4, 7, 9.96, 12.4, 99.5].map(percent), ['0%', '0.4%', '7.0%', '10.0%', '12%', '100%']);
});
