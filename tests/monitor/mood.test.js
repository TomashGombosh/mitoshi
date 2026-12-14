import {howlNotice, initialMood, LIMITS, nextMood, shouldNotify} from '../../extension/monitor/mood.js';
import {assertEqual, test} from '../harness.js';

const calm = {cpu: 40, memoryAvailable: 50, diskUsed: 50};

// The poses after readings taken every 5 seconds from 0.
function poses(...readings) {
    let mood = initialMood;
    return readings.map((reading, index) => {
        mood = nextMood(mood, {at: index * 5, ...calm, ...reading});
        return mood.pose;
    });
}

// The mood after `seconds` of the same reading, every 5 seconds.
function after(seconds, reading, mood = initialMood, start = 0) {
    for (let at = start; at <= start + seconds; at += 5)
        mood = nextMood(mood, {at, ...calm, ...reading});
    return mood;
}

test('the wolf watches while nothing is high or quiet', () => {
    assertEqual(poses({cpu: null}, {}, {}), ['watch', 'watch', 'watch']);
});

test('a disk 80% full makes the wolf guard, and 90% makes him howl', () => {
    assertEqual(poses({diskUsed: 79.9}, {diskUsed: 80}, {diskUsed: 90}),
        ['watch', 'guard', 'howl']);
    assertEqual(nextMood(initialMood, {at: 0, ...calm, diskUsed: 91}).reasons, ['disk']);
});

test('under 15% memory available makes the wolf guard, and under 5% makes him howl', () => {
    assertEqual(poses({memoryAvailable: 15}, {memoryAvailable: 14.9}, {memoryAvailable: 4.9}),
        ['watch', 'guard', 'howl']);
    assertEqual(nextMood(initialMood, {at: 0, ...calm, memoryAvailable: 3}).reasons, ['memory']);
});

test('the processor must stay above 90% for 5 minutes before the wolf guards', () => {
    assertEqual(after(LIMITS.sustainSeconds - 5, {cpu: 95}).pose, 'watch');
    const busy = after(LIMITS.sustainSeconds, {cpu: 95});
    assertEqual([busy.pose, busy.reasons], ['guard', ['cpu']]);
    // One quieter moment starts the count again.
    const broken = after(LIMITS.sustainSeconds - 10, {cpu: 95},
        nextMood(after(100, {cpu: 95}), {at: 105, ...calm, cpu: 90}), 110);
    assertEqual(broken.pose, 'watch');
});

test('a busy processor never makes the wolf howl', () => {
    assertEqual(after(LIMITS.sustainSeconds * 3, {cpu: 100}).pose, 'guard');
});

test('every reason is given', () => {
    const mood = after(LIMITS.sustainSeconds, {cpu: 99, memoryAvailable: 10, diskUsed: 85});
    assertEqual([mood.pose, mood.reasons], ['guard', ['disk', 'memory', 'cpu']]);
    assertEqual(nextMood(mood, {at: 400, cpu: 99, memoryAvailable: 4, diskUsed: 85}).reasons, ['memory']);
});

test('the wolf rests after 5 minutes under 10% processor, if nothing is high', () => {
    assertEqual(after(LIMITS.sustainSeconds - 5, {cpu: 5}).pose, 'watch');
    assertEqual(after(LIMITS.sustainSeconds, {cpu: 5}).pose, 'rest');
    assertEqual(after(LIMITS.sustainSeconds, {cpu: 10}).pose, 'watch');
    assertEqual(after(LIMITS.sustainSeconds, {cpu: 5, diskUsed: 85}).pose, 'guard');
    assertEqual(nextMood(after(LIMITS.sustainSeconds, {cpu: 5}), {at: 305, ...calm, cpu: 50}).pose, 'watch');
});

test('a raised pose stays until readings have been lower for a minute', () => {
    const guarding = nextMood(initialMood, {at: 0, ...calm, memoryAvailable: 14});
    const lower = after(LIMITS.calmSeconds - 5, {memoryAvailable: 16}, guarding, 5);
    assertEqual([lower.pose, lower.reasons], ['guard', ['memory']]);
    assertEqual(nextMood(lower, {at: LIMITS.calmSeconds + 5, ...calm}).pose, 'watch');

    // A high reading during that minute starts it again.
    const again = nextMood(after(30, {memoryAvailable: 16}, guarding, 5), {at: 40, ...calm, memoryAvailable: 14});
    assertEqual(after(LIMITS.calmSeconds - 5, {memoryAvailable: 16}, again, 45).pose, 'guard');
});

test('a howl calms down to guard, then to watch', () => {
    const howling = nextMood(initialMood, {at: 0, ...calm, diskUsed: 95});
    const lower = after(LIMITS.calmSeconds, {diskUsed: 85}, howling, 5);
    assertEqual([lower.pose, lower.reasons], ['guard', ['disk']]);
    assertEqual(after(LIMITS.calmSeconds, {diskUsed: 50}, lower, 70).pose, 'watch');
});

test('a reading that cannot be taken raises nothing', () => {
    assertEqual(poses({cpu: null, memoryAvailable: null, diskUsed: null}), ['watch']);
});

test('only starting to howl notifies, and at most once a day', () => {
    const day = LIMITS.notifyEverySeconds;
    assertEqual([
        shouldNotify('guard', 'howl', null, 1000),
        shouldNotify('watch', 'howl', 1000 - day, 1000),
        shouldNotify('watch', 'howl', 1001 - day, 1000),
        shouldNotify('howl', 'howl', null, 1000),
        shouldNotify('watch', 'guard', null, 1000),
    ], [true, true, false, false, false]);
});

test('the notice says how much can be cleaned when the disk is full', () => {
    const reading = {disk: {usedPercent: 92.4, freeBytes: 30}, memory: {}, memoryAvailable: 3.6};
    const notice = (reasons, cleanableBytes) => howlNotice({reasons, reading, cleanableBytes, size: bytes => `${bytes} B`});

    assertEqual(notice(['disk'], 12), {title: 'Disk nearly full',
        body: 'Disk 92% used, 30 B free. Mitoshi found 12 B you can clean.'});
    assertEqual(notice(['disk'], 0).body, 'Disk 92% used, 30 B free.');
    // Cleaning files does not free memory.
    assertEqual(notice(['memory'], 12), {title: 'Memory nearly full',
        body: 'Memory 4% available. The Mitoshi menu shows which programs use the most.'});
    assertEqual(notice(['disk', 'memory'], 12).title, 'Disk and memory nearly full');
});
