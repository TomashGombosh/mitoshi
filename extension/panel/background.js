import GLib from 'gi://GLib';

import {scanWait} from '../monitor/schedule.js';
import {wallClock} from './scanner.js';

// How often to see whether a scan is due.
const CHECK_SECONDS = 60;

const uptime = () => GLib.get_monotonic_time() / 1e6;

/**
 * Checks for files to clean a few times a day, so the panel opens with advice
 * and a notice can say how much can be cleaned. It only ever scans: nothing
 * is removed without the panel, a tick and a confirmation.
 */
export class BackgroundScans {
    /**
     * @param {object} options
     * @param {import('./scanner.js').Scanner} options.scanner
     * @param {() => boolean} options.busy whether the panel is open or cleaning
     * @param {() => boolean} options.enabled the user's setting
     * @param {{onBattery: boolean, powerSaver: boolean}} options.power
     * @param {() => number} [options.now] wall-clock seconds
     * @param {() => number} [options.clock] seconds since some moment, never turned back
     */
    constructor({scanner, busy, enabled, power, now = wallClock, clock = uptime}) {
        this._scanner = scanner;
        this._busy = busy;
        this._enabled = enabled;
        this._power = power;
        this._now = now;
        this._clock = clock;
        this._startedAt = clock();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, CHECK_SECONDS, () => {
            this.check();
            return GLib.SOURCE_CONTINUE;
        });
    }

    /**
     * Starts a background scan if one is due.
     *
     * @returns {string|null} why it waits, or null if it started one
     */
    check() {
        const {finishedAt} = this._scanner.advice;
        const enabled = this._enabled;
        const wait = scanWait({
            sinceStart: this._clock() - this._startedAt,
            sinceScan: finishedAt === null ? null : this._now() - finishedAt,
            busy: this._scanner.scanning || this._busy(),
            onBattery: this._power.onBattery,
            powerSaver: this._power.powerSaver,
            get enabled() {
                return enabled();
            },
        });
        if (wait === null)
            this._scanner.scan({background: true});
        return wait;
    }

    destroy() {
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
    }
}
