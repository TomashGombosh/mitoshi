import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {isAbsolute, resolve} from 'node:path';

import {expandHome} from '../../../extension/engine/domain/settings.js';
import {slashed} from './folders.js';

// The settings file is the same one the extension reads and writes, so what it
// may hold and what is refused is the same too.

/** Everything in the file, including what this version does not know about. */
export function readSettings(path) {
    let contents;
    try {
        contents = readFileSync(path);
    } catch (error) {
        if (error.code === 'ENOENT')
            return {};
        throw error;
    }
    const settings = JSON.parse(new TextDecoder().decode(contents));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings))
        throw new Error('The settings file does not hold settings');
    return settings;
}

function absolutePaths(values, field) {
    if (!Array.isArray(values) || values.some(value => typeof value !== 'string'))
        throw new Error(`"${field}" must be a list of folders`);
    return values.map(value => {
        const path = expandHome(value, slashed(homedir()));
        if (!isAbsolute(path))
            throw new Error(`"${field}" needs full paths, not ${value}`);
        return slashed(resolve(path));
    });
}

/** Reads the user's chosen folders. No file yet means none chosen. */
export function loadConfig(path) {
    const settings = readSettings(path);
    return {
        projectFolders: absolutePaths(settings.projectFolders ?? [], 'projectFolders'),
        ignore: absolutePaths(settings.ignore ?? [], 'ignore'),
    };
}

/** A setting that is on unless the user turned it off. */
export function loadSwitch(name, path) {
    const value = readSettings(path)[name] ?? true;
    if (typeof value !== 'boolean')
        throw new Error(`"${name}" must be true or false`);
    return value;
}

/** Whether checks may ask GitHub about pull requests. */
export const loadAskGitHub = path => loadSwitch('askGitHub', path);
