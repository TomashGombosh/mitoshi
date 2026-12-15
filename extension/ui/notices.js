import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {howlNotice, shouldNotify} from '../monitor/mood.js';

/**
 * Tells the user when the wolf starts to howl, at most once a day. When it
 * last did is kept in a file, so logging in again does not repeat it.
 */
export class Notices {
    /**
     * @param {object} options
     * @param {object} options.icon a Gio.Icon
     * @param {() => number} [options.cleanableBytes] what the last scan found that can be cleaned
     * @param {string} [options.statePath]
     */
    constructor({icon, cleanableBytes = () => 0,
        statePath = GLib.build_filenamev([GLib.get_user_state_dir(), 'mitoshi-cleaner', 'state.json'])}) {
        this._icon = icon;
        this._cleanableBytes = cleanableBytes;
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
        const now = Math.floor(GLib.get_real_time() / 1e6);
        // Only a transition into howl needs the persisted rate limit.
        if (!shouldNotify(previousPose, mood.pose, null, now))
            return;
        const state = this._state();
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
        this._show(howlNotice({
            reasons: mood.reasons,
            reading,
            cleanableBytes: this._cleanableBytes(),
            size: bytes => GLib.format_size(bytes),
        }));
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
