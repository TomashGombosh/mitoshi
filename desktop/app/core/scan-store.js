import {readSnapshot} from '../../../extension/panel/advice.js';
import {readIfThere, removeIfThere, writePrivateFile} from './files.js';
import './log.js';

/** The last scan, kept in a file only its owner can read, so the panel opens with advice after a restart. */
export class ScanStore {
    constructor(path) {
        this._path = path;
    }

    /** @returns {Promise<object|null>} the saved scan, or null if there is none to use */
    async load() {
        try {
            const text = readIfThere(this._path);
            return text === null ? null : readSnapshot(JSON.parse(text));
        } catch (error) {
            logError(error, 'Mitoshi could not use its last scan');
            return null;
        }
    }

    save(snapshot) {
        this._keep(() => writePrivateFile(this._path, JSON.stringify(snapshot)));
    }

    clear() {
        this._keep(() => removeIfThere(this._path));
    }

    // Nothing is left open.
    destroy() {}

    _keep(change) {
        try {
            change();
        } catch (error) {
            logError(error, 'Mitoshi could not keep its last scan');
        }
    }
}
