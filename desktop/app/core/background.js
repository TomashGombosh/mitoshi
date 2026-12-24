import {performance} from 'node:perf_hooks';

import {scanWait} from '../../../extension/monitor/schedule.js';
import {wallClock} from '../../../extension/panel/scanner.js';

// How often to see whether a scan is due.
const CHECK_SECONDS = 60;

const uptime = () => performance.now() / 1000;

/** Checks for files to clean a few times a day. It only ever scans, by the rules in `monitor/schedule.js`. */
export class BackgroundScans {
    /**
     * @param {object} options
     * @param {import('../../../extension/panel/scanner.js').Scanner} options.scanner
     * @param {() => boolean} options.busy whether the panel is open or cleaning
     * @param {() => boolean} options.enabled the user's setting; may throw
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
        this._timer = setInterval(() => this.check(), CHECK_SECONDS * 1000);
    }

    _wait(enabled) {
        const {finishedAt} = this._scanner.advice;
        return scanWait({
            sinceStart: this._clock() - this._startedAt,
            sinceScan: finishedAt === null ? null : this._now() - finishedAt,
            busy: this._scanner.scanning || this._busy(),
            onBattery: this._power.onBattery,
            powerSaver: this._power.powerSaver,
            enabled,
        });
    }

    /** Starts a scan if one is due. The setting is read only then. @returns {string|null} why not */
    check() {
        let reason = this._wait(true);
        if (reason === null) {
            let enabled = false;
            try {
                enabled = this._enabled();
            } catch {
                // Settings that cannot be read turn it off.
            }
            reason = this._wait(enabled);
        }
        if (reason === null)
            this._scanner.scan({background: true});
        return reason;
    }

    destroy() {
        clearInterval(this._timer);
    }
}
