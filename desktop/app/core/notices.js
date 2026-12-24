import {howlNotice, shouldNotify} from '../../../extension/monitor/mood.js';
import {wallClock} from '../../../extension/panel/scanner.js';
import {readIfThere, writePrivateFile} from './files.js';
import './log.js';
import {size} from './size.js';

function stateIn(text) {
    try {
        const state = JSON.parse(text);
        return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
    } catch {
        return {};
    }
}

/**
 * Tells the user when the wolf starts to howl, at most once a day. When it last did
 * is kept in a file, so starting the app again does not repeat it.
 */
export class Notices {
    /**
     * @param {object} options
     * @param {string} options.path where to keep when it last told
     * @param {(notice: {title: string, body: string}) => void} options.show
     * @param {() => number} options.cleanableBytes what the last scan found that can be cleaned
     * @param {() => number} [options.now] wall-clock seconds
     */
    constructor({path, show, cleanableBytes, now = wallClock}) {
        this._path = path;
        this._show = show;
        this._cleanableBytes = cleanableBytes;
        this._now = now;
    }

    consider(previousPose, mood, reading) {
        const now = Math.floor(this._now());
        if (!shouldNotify(previousPose, mood.pose, null, now))
            return;
        try {
            const state = stateIn(readIfThere(this._path));
            const last = Number.isFinite(state.howlNotifiedAt) ? state.howlNotifiedAt : null;
            if (!shouldNotify(previousPose, mood.pose, last, now))
                return;
            // Saved first: if it cannot be, he would repeat himself all day.
            writePrivateFile(this._path, JSON.stringify({...state, howlNotifiedAt: now}));
            this._show(howlNotice({reasons: mood.reasons, reading, cleanableBytes: this._cleanableBytes(), size}));
        } catch (error) {
            logError(error, 'Mitoshi could not record or show the notification');
        }
    }
}
