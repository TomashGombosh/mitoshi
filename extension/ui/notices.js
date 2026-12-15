import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {readFile, writeState} from '../engine/adapters/state-file.js';
import {howlNotice, shouldNotify} from '../monitor/mood.js';

function stateFrom(contents) {
    if (contents === null)
        return {};
    try {
        const state = JSON.parse(new TextDecoder().decode(contents));
        return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
    } catch {
        return {};
    }
}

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
        this._file = Gio.File.new_for_path(statePath);
        this._pending = null;
    }

    async consider(previousPose, mood, reading) {
        const now = Math.floor(GLib.get_real_time() / 1e6);
        if (this._pending || !shouldNotify(previousPose, mood.pose, null, now))
            return;

        const operation = new Gio.Cancellable();
        this._pending = operation;
        try {
            const contents = await readFile(this._file, operation);
            const state = stateFrom(contents);
            const last = Number.isFinite(state.howlNotifiedAt) ? state.howlNotifiedAt : null;
            if (!shouldNotify(previousPose, mood.pose, last, now) || operation.is_cancelled())
                return;

            // Save the rate limit before showing the notification.
            await writeState(this._file, {...state, howlNotifiedAt: now}, operation);
            if (!operation.is_cancelled()) {
                this._show(howlNotice({
                    reasons: mood.reasons,
                    reading,
                    cleanableBytes: this._cleanableBytes(),
                    size: bytes => GLib.format_size(bytes),
                }));
            }
        } catch (error) {
            if (!operation.is_cancelled())
                logError(error, 'Mitoshi could not record or show the notification');
        } finally {
            this._pending = null;
        }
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
        this._pending?.cancel();
        this._source?.destroy();
        this._source = null;
    }
}
