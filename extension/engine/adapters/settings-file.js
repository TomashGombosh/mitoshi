import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {WOLF_POSITIONS} from '../domain/settings.js';
import {readFile, writeFile} from './state-file.js';

export const configPath = () =>
    GLib.build_filenamev([GLib.get_user_config_dir(), 'mitoshi-cleaner', 'config.json']);

export function parseSettings(contents) {
    const settings = JSON.parse(new TextDecoder().decode(contents));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings))
        throw new Error('The settings file does not hold settings');
    return settings;
}

export const settingsText = settings => `${JSON.stringify(settings, null, 2)}\n`;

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

const isShare = value => typeof value === 'number' && value >= 0 && value <= 1;

/** The corner the wolf sits in, or the place the user dropped him: see `wolfPlace`. */
export function wolfPosition(settings) {
    const value = settings.wolfPosition ?? WOLF_POSITIONS[0];
    if (WOLF_POSITIONS.includes(value))
        return value;
    if (!isShare(value.x) || !isShare(value.y)) {
        throw new Error(`"wolfPosition" must be one of ${WOLF_POSITIONS.join(', ')}, ` +
            'or a place such as {"x": 0.5, "y": 1} with numbers from 0 to 1');
    }
    return {x: value.x, y: value.y};
}

export async function readSettings(cancellable, path = configPath()) {
    const bytes = await readFile(Gio.File.new_for_path(path), cancellable);
    return bytes === null ? {} : parseSettings(bytes);
}

/**
 * Writes one setting without blocking, and keeps the others. A file that cannot be
 * read is left as it is, and this fails. A file that is a link is written where it leads.
 */
export async function saveSetting(name, value, path = configPath()) {
    const settings = {...await readSettings(null, path), [name]: value};
    await writeFile(Gio.File.new_for_path(path), settingsText(settings), Gio.FileCreateFlags.NONE, null);
}
