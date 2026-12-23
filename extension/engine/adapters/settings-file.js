import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {WOLF_POSITIONS} from '../domain/settings.js';
import {readFile} from './state-file.js';

export const configPath = () =>
    GLib.build_filenamev([GLib.get_user_config_dir(), 'mitoshi-cleaner', 'config.json']);

export function parseSettings(contents) {
    const settings = JSON.parse(new TextDecoder().decode(contents));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings))
        throw new Error('The settings file does not hold settings');
    return settings;
}

// A setting that is on unless the user turned it off.
const onUnlessOff = name => settings => {
    const value = settings[name] ?? true;
    if (typeof value !== 'boolean')
        throw new Error(`"${name}" must be true or false`);
    return value;
};

/** Whether the extension may check for files to clean in the background. */
export const backgroundScans = onUnlessOff('backgroundScans');

/** Whether checks may ask GitHub about pull requests. */
export const askGitHub = onUnlessOff('askGitHub');

/** Whether items that can be made again start ticked. */
export const preselect = onUnlessOff('preselect');

export function wolfPosition(settings) {
    const value = settings.wolfPosition ?? WOLF_POSITIONS[0];
    if (!WOLF_POSITIONS.includes(value))
        throw new Error(`"wolfPosition" must be one of ${WOLF_POSITIONS.join(', ')}`);
    return value;
}

export async function readSettings(cancellable, path = configPath()) {
    const bytes = await readFile(Gio.File.new_for_path(path), cancellable);
    return bytes === null ? {} : parseSettings(bytes);
}
