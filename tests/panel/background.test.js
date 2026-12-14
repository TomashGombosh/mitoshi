import {BackgroundScans} from '../../extension/panel/background.js';
import {assertEqual, test} from '../harness.js';

const HOUR = 60 * 60;

// The background scans with stand-ins, started at 0 on both clocks.
function background({finishedAt = null, scanning = false, busy = false, enabled = true, onBattery = false} = {}) {
    const scans = [];
    const scanner = {advice: {finishedAt}, scanning, scan: options => scans.push(options)};
    let wall = 100 * HOUR;
    let clock = 0;
    const checks = new BackgroundScans({
        scanner,
        busy: () => busy,
        enabled: () => enabled,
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

test('the first scan runs 10 minutes after starting, at the lowest priority', () => {
    const checks = background();

    assertEqual([checks.after(9 * 60), checks.scans], ['just started', []]);
    assertEqual([checks.after(60), checks.scans], [null, [{background: true}]]);
    checks.destroy();
});

test('the last scan, from the panel too, counts on the wall clock', () => {
    const recent = background({finishedAt: 100 * HOUR - HOUR});
    const old = background({finishedAt: 100 * HOUR - 6 * HOUR});

    assertEqual([recent.after(10 * 60), old.after(10 * 60)], ['checked recently', null]);
    recent.destroy();
    old.destroy();
});

test('an open or cleaning panel, a running scan, the battery or the setting hold it off', () => {
    const waits = [{busy: true}, {scanning: true}, {onBattery: true}, {enabled: false}].map(state => {
        const checks = background(state);
        const wait = checks.after(HOUR);
        checks.destroy();
        return [wait, checks.scans.length];
    });

    assertEqual(waits, [['busy', 0], ['busy', 0], ['on battery', 0], ['turned off', 0]]);
});
