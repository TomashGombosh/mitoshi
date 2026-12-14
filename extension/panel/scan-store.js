import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {readSnapshot} from './advice.js';

export const scanStorePath = () =>
    GLib.build_filenamev([GLib.get_user_cache_dir(), 'mitoshi-cleaner', 'last-scan.json']);

/**
 * The last scan, kept in a file: GNOME turns extensions off while the screen
 * is locked, and the panel should open with advice after unlocking. Only the
 * owner can read the file.
 */
export class ScanStore {
    constructor(path = scanStorePath()) {
        this._file = Gio.File.new_for_path(path);
        // Writes run one after another, so the last one asked for wins.
        this._queue = Promise.resolve();
    }

    /** @returns {Promise<object|null>} the saved scan, or null if there is none to use */
    load() {
        return new Promise(resolve => this._file.load_contents_async(null, (_file, answer) => {
            try {
                const [, contents] = this._file.load_contents_finish(answer);
                resolve(readSnapshot(JSON.parse(new TextDecoder().decode(contents))));
            } catch (error) {
                if (!error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                    logError(error, 'Mitoshi could not use its last scan');
                resolve(null);
            }
        }));
    }

    /** @returns {Promise<void>} once written; a failure is logged */
    save(snapshot) {
        return this._then(() => new Promise((resolve, reject) => {
            GLib.mkdir_with_parents(this._file.get_parent().get_path(), 0o700);
            const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(snapshot)));
            this._file.replace_contents_bytes_async(bytes, null, false,
                Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null, (_file, answer) => {
                    try {
                        this._file.replace_contents_finish(answer);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                });
        }));
    }

    /** @returns {Promise<void>} once removed; a failure is logged */
    clear() {
        return this._then(() => new Promise((resolve, reject) => {
            this._file.delete_async(GLib.PRIORITY_DEFAULT, null, (_file, answer) => {
                try {
                    this._file.delete_finish(answer);
                    resolve();
                } catch (error) {
                    if (error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                        resolve();
                    else
                        reject(error);
                }
            });
        }));
    }

    _then(step) {
        this._queue = this._queue.then(step)
            .catch(error => logError(error, 'Mitoshi could not keep its last scan'));
        return this._queue;
    }
}
