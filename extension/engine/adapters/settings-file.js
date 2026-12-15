import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {readFile} from './state-file.js';

export const configPath = () =>
    GLib.build_filenamev([GLib.get_user_config_dir(), 'mitoshi-cleaner', 'config.json']);

export function parseSettings(contents) {
    const settings = JSON.parse(new TextDecoder().decode(contents));
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings))
        throw new Error('The settings file does not hold settings');
    return settings;
}

export function backgroundScans(settings) {
    const value = settings.backgroundScans ?? true;
    if (typeof value !== 'boolean')
        throw new Error('"backgroundScans" must be true or false');
    return value;
}

export async function readSettings(cancellable, path = configPath()) {
    const bytes = await readFile(Gio.File.new_for_path(path), cancellable);
    return bytes === null ? {} : parseSettings(bytes);
}
