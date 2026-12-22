import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {readFile, writeState} from '../engine/adapters/state-file.js';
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
        this._loading = new Gio.Cancellable();
        // Writes run one after another, so the last one asked for wins.
        this._queue = Promise.resolve();
    }

    /** @returns {Promise<object|null>} the saved scan, or null if there is none to use */
    async load() {
        try {
            const contents = await readFile(this._file, this._loading);
            if (contents !== null)
                return readSnapshot(JSON.parse(new TextDecoder().decode(contents)));
        } catch (error) {
            if (!this._loading.is_cancelled())
                logError(error, 'Mitoshi could not use its last scan');
        }
        return null;
    }

    /** @returns {Promise<void>} once written; a failure is logged */
    save(snapshot) {
        return this._then(() => writeState(this._file, snapshot, null));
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

    /** Gives up loading. A scan being saved or removed still is, so the file stays true. */
    destroy() {
        this._loading.cancel();
    }

    _then(step) {
        this._queue = this._queue.then(step)
            .catch(error => logError(error, 'Mitoshi could not keep its last scan'));
        return this._queue;
    }
}
