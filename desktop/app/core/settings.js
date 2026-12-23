import {homedir} from 'node:os';

import {shortenHome, WOLF_POSITIONS} from '../../../extension/engine/domain/settings.js';
import {loadConfig, loadSwitch, readSettings} from '../../engine/adapters/config.js';
import {realPath, slashed} from '../../engine/adapters/folders.js';
import {writeSettingsFile} from './files.js';

/** The settings that are on or off. All are on unless the user turned them off. */
export const SWITCHES = Object.freeze(['backgroundScans', 'askGitHub', 'preselect']);

const isShare = value => typeof value === 'number' && value >= 0 && value <= 1;

function checkedPosition(value) {
    if (WOLF_POSITIONS.includes(value))
        return value;
    if (!isShare(value?.x) || !isShare(value?.y)) {
        throw new Error(`"wolfPosition" must be one of ${WOLF_POSITIONS.join(', ')}, ` +
            'or a place such as {"x": 0.5, "y": 1} with numbers from 0 to 1');
    }
    return {x: value.x, y: value.y};
}

/**
 * The settings file, which the engine reads too. Each value is read from the file
 * when it is asked for, and saving one keeps the others. A file that cannot be read
 * is an error, and is never written over.
 */
export class Settings {
    constructor(path) {
        this._path = path;
    }

    _change(change) {
        const settings = {...readSettings(this._path), ...change};
        writeSettingsFile(this._path, `${JSON.stringify(settings, null, 2)}\n`);
    }

    get folders() {
        return loadConfig(this._path);
    }

    saveFolders({projectFolders, ignore}) {
        // By the name it goes by and by where that leads: a chosen folder has its links followed.
        const homes = [...new Set([slashed(homedir()), realPath(homedir())])];
        const shorten = folders => folders.map(folder => homes.reduce(shortenHome, folder));
        this._change({projectFolders: shorten(projectFolders), ignore: shorten(ignore)});
    }

    isOn(name) {
        return loadSwitch(name, this._path);
    }

    saveSwitch(name, on) {
        this._change({[name]: on});
    }

    /** The corner the wolf sits in, or the place he was dropped at in GNOME: see `wolfPlace`. */
    get wolfPosition() {
        // Nothing saved, or null as the extension writes for it, is the usual corner.
        return checkedPosition(readSettings(this._path).wolfPosition ?? WOLF_POSITIONS[0]);
    }

    saveWolfPosition(position) {
        this._change({wolfPosition: checkedPosition(position)});
    }

    /** The provider and model for Explain, or null while it is off. */
    get explanations() {
        return readSettings(this._path).explanations ?? null;
    }

    saveExplanations(settings) {
        // JSON leaves out what is undefined.
        this._change({explanations: settings ? {provider: settings.provider, model: settings.model} : undefined});
    }
}
