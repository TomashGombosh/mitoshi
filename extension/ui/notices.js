import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {shouldNotify} from '../monitor/mood.js';

const percent = value => `${Math.round(value)}%`;

/** What to say when the wolf starts to howl. */
function message(reasons, reading) {
    const disk = reasons.includes('disk') && reading.disk;
    const memory = reasons.includes('memory') && reading.memory;
    const lines = [
        disk && `Disk ${percent(reading.disk.usedPercent)} used, ${GLib.format_size(reading.disk.freeBytes)} free.`,
        memory && `Memory ${percent(reading.memoryAvailable)} available. ` +
            'The Mitoshi menu shows which programs use the most.',
    ].filter(Boolean);
    const title = disk && memory ? 'Disk and memory nearly full'
        : disk ? 'Disk nearly full' : 'Memory nearly full';
    return {title, body: lines.join('\n')};
}

/**
 * Tells the user when the wolf starts to howl, at most once a day. When it
 * last did is kept in a file, so logging in again does not repeat it.
 */
export class Notices {
    /**
     * @param {object} options
     * @param {object} options.icon a Gio.Icon
     * @param {string} [options.statePath]
     */
    constructor({icon, statePath = GLib.build_filenamev([GLib.get_user_state_dir(), 'mitoshi-cleaner', 'state.json'])}) {
        this._icon = icon;
        this._statePath = statePath;
    }

    _state() {
        try {
            const [, contents] = GLib.file_get_contents(this._statePath);
            const state = JSON.parse(new TextDecoder().decode(contents));
            return state !== null && typeof state === 'object' && !Array.isArray(state) ? state : {};
        } catch {
            return {};
        }
    }

    /**
     * @param {string} previousPose
     * @param {{pose: string, reasons: string[]}} mood
     * @param {object} reading
     */
    consider(previousPose, mood, reading) {
        const state = this._state();
        const now = Math.floor(GLib.get_real_time() / 1e6);
        const last = Number.isFinite(state.howlNotifiedAt) ? state.howlNotifiedAt : null;
        if (!shouldNotify(previousPose, mood.pose, last, now))
            return;

        // Kept first, so that a failure to show can never repeat it.
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(this._statePath), 0o700);
            GLib.file_set_contents(this._statePath, JSON.stringify({...state, howlNotifiedAt: now}));
        } catch (error) {
            logError(error, 'Mitoshi could not record the notification');
            return;
        }
        this._show(message(mood.reasons, reading));
    }

    _show({title, body}) {
        if (!this._source) {
            this._source = new MessageTray.Source({title: 'Mitoshi', icon: this._icon});
            this._source.connect('destroy', () => {
                this._source = null;
            });
            Main.messageTray.add(this._source);
        }
        this._source.addNotification(new MessageTray.Notification({
            source: this._source, title, body, urgency: MessageTray.Urgency.HIGH,
        }));
    }

    destroy() {
        this._source?.destroy();
        this._source = null;
    }
}
