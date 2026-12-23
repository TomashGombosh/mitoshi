import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {expandHome, shortenHome} from '../domain/settings.js';
import {
    askGitHub, backgroundScans, configPath, parseSettings, preselect, settingsText, wolfPosition,
} from './settings-file.js';

export {configPath};

// Everything in the file, including what this version does not know about.
function readSettings(path) {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null))
        return {};

    const [, contents] = file.load_contents(null);
    return parseSettings(contents);
}

function absolutePaths(values, field) {
    if (!Array.isArray(values) || values.some(value => typeof value !== 'string'))
        throw new Error(`"${field}" must be a list of folders`);
    return values.map(value => {
        const path = expandHome(value, GLib.get_home_dir());
        if (!GLib.path_is_absolute(path))
            throw new Error(`"${field}" needs full paths, not ${value}`);
        return GLib.canonicalize_filename(path, null);
    });
}

/** Reads the user's chosen folders. No file yet means none chosen. */
export function loadConfig(path = configPath()) {
    const settings = readSettings(path);
    return {
        projectFolders: absolutePaths(settings.projectFolders ?? [], 'projectFolders'),
        ignore: absolutePaths(settings.ignore ?? [], 'ignore'),
    };
}

function writeSettings(settings, path) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
    // Replaced in one step, so a failure never leaves half a file.
    Gio.File.new_for_path(path).replace_contents(
        new TextEncoder().encode(settingsText(settings)), null, false, Gio.FileCreateFlags.NONE, null);
}

/**
 * Writes the folders and keeps the other settings. A file that cannot be read
 * is left as it is, and this fails.
 */
export function saveConfig({projectFolders, ignore}, path = configPath()) {
    const home = GLib.get_home_dir();
    writeSettings({
        ...readSettings(path),
        projectFolders: projectFolders.map(folder => shortenHome(folder, home)),
        ignore: ignore.map(folder => shortenHome(folder, home)),
    }, path);
}

/** Whether the extension may check for files to clean in the background: yes, unless turned off. */
export function loadBackgroundScans(path = configPath()) {
    return backgroundScans(readSettings(path));
}

/** Writes the setting and keeps the others, like `saveConfig`. */
export function saveBackgroundScans(on, path = configPath()) {
    writeSettings({...readSettings(path), backgroundScans: on}, path);
}

/** Whether checks may ask GitHub about pull requests: yes, unless turned off. */
export function loadAskGitHub(path = configPath()) {
    return askGitHub(readSettings(path));
}

/** Writes the setting and keeps the others, like `saveConfig`. */
export function saveAskGitHub(on, path = configPath()) {
    writeSettings({...readSettings(path), askGitHub: on}, path);
}

/** Whether items that can be made again start ticked: yes, unless turned off. */
export function loadPreselect(path = configPath()) {
    return preselect(readSettings(path));
}

/** Writes the setting and keeps the others, like `saveConfig`. */
export function savePreselect(on, path = configPath()) {
    writeSettings({...readSettings(path), preselect: on}, path);
}

/** The corner of the main display the wolf sits in, or the place the user dropped him. */
export function loadWolfPosition(path = configPath()) {
    return wolfPosition(readSettings(path));
}

/** Writes the position and keeps the other settings. An unknown one is refused. */
export function saveWolfPosition(position, path = configPath()) {
    writeSettings({...readSettings(path), wolfPosition: wolfPosition({wolfPosition: position})}, path);
}

export function loadExplanations(path = configPath()) {
    return readSettings(path).explanations ?? null;
}

export function saveExplanations(settings, path = configPath()) {
    const config = readSettings(path);
    if (settings)
        config.explanations = {provider: settings.provider, model: settings.model};
    else
        delete config.explanations;
    writeSettings(config, path);
}
