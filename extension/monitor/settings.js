import Gio from 'gi://Gio';

import {configPath, readSettings} from '../engine/adapters/settings-file.js';

/**
 * Follows one setting: hands it over at the start and whenever the settings
 * file changes, since preferences save it from another process. A file that
 * cannot be used changes nothing, unless `failed` does; preferences say what
 * is wrong with it.
 */
export class SettingWatch {
    /**
     * @param {object} options
     * @param {(settings: object) => any} options.pick takes the setting out of the file's; may throw
     * @param {(value: any) => void} options.changed
     * @param {() => void} [options.failed] called when the file cannot be used
     * @param {string} [options.path]
     */
    constructor({pick, changed, failed = () => {}, path = configPath()}) {
        this._pick = pick;
        this._changed = changed;
        this._failed = failed;
        this._path = path;
        this._reading = null;
        // Also the file itself, not only its name in the folder: it may be a link into
        // someone's dotfiles, which is then written in place.
        this._monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.WATCH_HARD_LINKS, null);
        this._monitorId = this._monitor.connect('changed', () => this._read());
        this._read();
    }

    async _read() {
        // One save can send several notices. The last read has the newest file.
        this._reading?.cancel();
        const operation = new Gio.Cancellable();
        this._reading = operation;
        let value;
        try {
            value = this._pick(await readSettings(operation, this._path));
        } catch {
            if (!operation.is_cancelled())
                this._failed();
            return;
        }
        if (!operation.is_cancelled())
            this._changed(value);
    }

    destroy() {
        this._monitor.disconnect(this._monitorId);
        this._monitor.cancel();
        this._reading.cancel();
    }
}
