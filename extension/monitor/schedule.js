/** When Mitoshi checks for files to clean without being asked. Times are seconds. */
export const SCHEDULE = Object.freeze({
    // After the extension starts: logging in, or unlocking the screen.
    firstAfterSeconds: 10 * 60,
    // Since the last scan, from the panel too.
    everySeconds: 6 * 60 * 60,
});

/**
 * Why a background scan waits, or null when one is due. `enabled` is read
 * last, because reading the user's setting reads a file.
 *
 * @param {object} state
 * @param {number} state.sinceStart seconds since the extension started
 * @param {number|null} state.sinceScan seconds since the last scan finished,
 *     or null if there was none; below 0 when the clock was turned back
 * @param {boolean} state.busy a scan or a cleanup runs, or the panel is open
 * @param {boolean} state.onBattery
 * @param {boolean} state.powerSaver
 * @param {boolean} state.enabled the user's setting
 */
export function scanWait(state, schedule = SCHEDULE) {
    if (state.busy)
        return 'busy';
    if (state.sinceStart < schedule.firstAfterSeconds)
        return 'just started';
    const {sinceScan} = state;
    if (sinceScan !== null && sinceScan >= 0 && sinceScan < schedule.everySeconds)
        return 'checked recently';
    if (state.onBattery)
        return 'on battery';
    if (state.powerSaver)
        return 'power saver';
    if (!state.enabled)
        return 'turned off';
    return null;
}
