import {BackgroundScans} from '../../extension/panel/background.js';
import {assertEqual, test} from '../harness.js';

const HOUR = 60 * 60;

// The background scans with stand-ins, started at 0 on both clocks.
function background({
    finishedAt = null, scanning = false, busy = () => false, enabled = true, onBattery = false,
} = {}) {
    const scans = [];
    const scanner = {advice: {finishedAt}, scanning, scan: options => scans.push(options)};
    let wall = 100 * HOUR;
    let clock = 0;
    const checks = new BackgroundScans({
        scanner,
        busy,
        enabled: typeof enabled === 'function' ? enabled : async () => enabled,
        power: {onBattery, powerSaver: false},
        now: () => wall,
        clock: () => clock,
    });
    return {
        scans,
        // Moves both clocks on, then checks.
        after(seconds) {
            wall += seconds;
            clock += seconds;
            return checks.check();
        },
        destroy: () => checks.destroy(),
    };
}

test('the first scan runs 10 minutes after starting, at the lowest priority', async () => {
    const checks = background();

    assertEqual([await checks.after(9 * 60), checks.scans], ['just started', []]);
    assertEqual([await checks.after(60), checks.scans], [null, [{background: true}]]);
    checks.destroy();
});

test('the last scan, from the panel too, counts on the wall clock', async () => {
    const recent = background({finishedAt: 100 * HOUR - HOUR});
    const old = background({finishedAt: 100 * HOUR - 6 * HOUR});

    assertEqual([await recent.after(10 * 60), await old.after(10 * 60)], ['checked recently', null]);
    recent.destroy();
    old.destroy();
});

test('an open or cleaning panel, a running scan, the battery or the setting hold it off', async () => {
    const waits = await Promise.all([{busy: () => true}, {scanning: true}, {onBattery: true}, {enabled: false}].map(async state => {
        const checks = background(state);
        const wait = await checks.after(HOUR);
        checks.destroy();
        return [wait, checks.scans.length];
    }));

    assertEqual(waits, [['busy', 0], ['busy', 0], ['on battery', 0], ['turned off', 0]]);
});

test('a delayed background setting cannot start a scan after disable or when the menu opens', async () => {
    for (const disable of [false, true]) {
        let finish;
        let busy = false;
        const reads = [];
        const checks = background({
            busy: () => busy,
            enabled: cancellable => new Promise(resolve => {
                reads.push(cancellable);
                finish = resolve;
            }),
        });
        const checking = checks.after(10 * 60);
        assertEqual(await checks.after(1), 'busy');
        assertEqual(reads.length, 1);
        if (disable)
            checks.destroy();
        else
            busy = true;
        finish(true);
        assertEqual(await checking, disable ? 'stopped' : 'busy');
        assertEqual(checks.scans, []);
        assertEqual(reads[0].is_cancelled(), disable);
        if (!disable)
            checks.destroy();
    }
});
