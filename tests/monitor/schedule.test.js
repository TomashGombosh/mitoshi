import {SCHEDULE, scanWait} from '../../extension/monitor/schedule.js';
import {assertEqual, test} from '../harness.js';

const HOUR = 60 * 60;
// Due: started long ago, last scanned 7 hours ago, plugged in, nothing else running.
const due = {sinceStart: 8 * HOUR, sinceScan: 7 * HOUR, busy: false, onBattery: false, powerSaver: false, enabled: true};
const wait = changes => scanWait({...due, ...changes});

test('a background scan is due 6 hours after the last scan, or when there was none', () => {
    assertEqual([wait({}), wait({sinceScan: null}), wait({sinceScan: SCHEDULE.everySeconds})], [null, null, null]);
    assertEqual(wait({sinceScan: SCHEDULE.everySeconds - 1}), 'checked recently');
});

test('the first one waits 10 minutes after logging in or unlocking', () => {
    assertEqual([wait({sinceStart: 0, sinceScan: null}), wait({sinceStart: SCHEDULE.firstAfterSeconds - 1})],
        ['just started', 'just started']);
    assertEqual(wait({sinceStart: SCHEDULE.firstAfterSeconds, sinceScan: null}), null);
});

test('a scan from the panel counts, so it moves the next one back', () => {
    assertEqual(wait({sinceScan: 5 * 60}), 'checked recently');
});

test('nothing runs on battery, in power saver, while busy, or when turned off', () => {
    assertEqual([wait({onBattery: true}), wait({powerSaver: true}), wait({busy: true}), wait({enabled: false})],
        ['on battery', 'power saver', 'busy', 'turned off']);
});

test('a clock turned back does not hold scans off for hours', () => {
    assertEqual(wait({sinceScan: -3 * HOUR}), null);
});

test('the setting is read only when a scan would otherwise run', () => {
    let reads = 0;
    const counted = changes => scanWait({...due, ...changes, get enabled() {
        reads++;
        return true;
    }});

    counted({busy: true});
    counted({sinceStart: 0});
    counted({sinceScan: 60});
    counted({onBattery: true});
    assertEqual(reads, 0);
    assertEqual([counted({}), reads], [null, 1]);
});
