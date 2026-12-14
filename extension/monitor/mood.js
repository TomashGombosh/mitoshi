/**
 * Which pose the wolf takes from the latest readings. Percentages run from 0
 * to 100, and times are seconds.
 */
export const LIMITS = Object.freeze({
    howl: Object.freeze({diskUsed: 90, memoryAvailable: 5}),
    guard: Object.freeze({diskUsed: 80, memoryAvailable: 15, cpu: 90}),
    rest: Object.freeze({cpu: 10}),
    // How long the processor must stay busy for guard, or quiet for rest.
    sustainSeconds: 5 * 60,
    // How long readings must stay lower before a raised pose is dropped, so
    // the wolf does not flicker while a reading hovers at a limit.
    calmSeconds: 60,
    notifyEverySeconds: 24 * 60 * 60,
});

const LEVELS = ['watch', 'guard', 'howl'];

/**
 * @typedef {object} Reading
 * @property {number} at seconds on a clock that only moves forward
 * @property {number|null} cpu percentage busy since the previous reading
 * @property {number|null} memoryAvailable percentage of memory available
 * @property {number|null} diskUsed percentage used on the fullest disk
 */

/** The pose before the first reading. */
export const initialMood = Object.freeze({
    pose: 'watch', level: 0, reasons: [], busySince: null, quietSince: null, calmSince: null,
});

// Since when a condition has held without a break, or null.
const since = (holds, previous, at) => holds ? previous ?? at : null;
const lasted = (start, at, limits) => start !== null && at - start >= limits.sustainSeconds;

function alarms({diskUsed, memoryAvailable}, busyLong, limits) {
    const reasons = level => [
        diskUsed !== null && diskUsed >= limits[level].diskUsed && 'disk',
        memoryAvailable !== null && memoryAvailable < limits[level].memoryAvailable && 'memory',
        level === 'guard' && busyLong && 'cpu',
    ].filter(Boolean);
    const howl = reasons('howl');
    if (howl.length > 0)
        return {level: 2, reasons: howl};
    return {level: reasons('guard').length > 0 ? 1 : 0, reasons: reasons('guard')};
}

/**
 * The mood after one more reading.
 *
 * @param {typeof initialMood} mood
 * @param {Reading} reading
 */
export function nextMood(mood, reading, limits = LIMITS) {
    const {at, cpu} = reading;
    const busySince = since(cpu !== null && cpu > limits.guard.cpu, mood.busySince, at);
    const quietSince = since(cpu !== null && cpu < limits.rest.cpu, mood.quietSince, at);
    const now = alarms(reading, lasted(busySince, at, limits), limits);

    let {level, reasons} = now;
    let calmSince = null;
    if (now.level < mood.level) {
        calmSince = mood.calmSince ?? at;
        if (at - calmSince < limits.calmSeconds)
            ({level, reasons} = mood);
        else
            calmSince = null;
    }
    const resting = level === 0 && lasted(quietSince, at, limits);
    return {pose: resting ? 'rest' : LEVELS[level], level, reasons, busySince, quietSince, calmSince};
}

/**
 * Whether to notify now: only on starting to howl, and at most once a day.
 *
 * @param {string} previousPose
 * @param {string} pose
 * @param {number|null} lastNotifiedAt wall-clock seconds, or null if never
 * @param {number} now wall-clock seconds
 */
export function shouldNotify(previousPose, pose, lastNotifiedAt, now, limits = LIMITS) {
    return pose === 'howl' && previousPose !== 'howl' &&
        (lastNotifiedAt === null || now - lastNotifiedAt >= limits.notifyEverySeconds);
}

const percent = value => `${Math.round(value)}%`;

/**
 * What to say when the wolf starts to howl.
 *
 * @param {object} state
 * @param {string[]} state.reasons what is high
 * @param {object} state.reading the meters' reading
 * @param {number} state.cleanableBytes what the last scan found that can be cleaned
 * @param {(bytes: number) => string} state.size how to write an amount
 */
export function howlNotice({reasons, reading, cleanableBytes, size}) {
    const disk = reasons.includes('disk') && reading.disk;
    const memory = reasons.includes('memory') && reading.memory;
    // Cleaning files frees disk space, not memory.
    const found = cleanableBytes > 0 ? ` Mitoshi found ${size(cleanableBytes)} you can clean.` : '';
    const lines = [
        disk && `Disk ${percent(reading.disk.usedPercent)} used, ${size(reading.disk.freeBytes)} free.${found}`,
        memory && `Memory ${percent(reading.memoryAvailable)} available. ` +
            'The Mitoshi menu shows which programs use the most.',
    ].filter(Boolean);
    const title = disk && memory ? 'Disk and memory nearly full'
        : disk ? 'Disk nearly full' : 'Memory nearly full';
    return {title, body: lines.join('\n')};
}
