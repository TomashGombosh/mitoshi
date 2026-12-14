import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

function absolutePaths(values, field) {
    if (!Array.isArray(values) || values.some(value => typeof value !== 'string'))
        throw new Error(`"${field}" must be a list of folders`);
    return values.map(value => {
        const path = value.replace(/^~(?=$|\/)/, GLib.get_home_dir());
        if (!GLib.path_is_absolute(path))
            throw new Error(`"${field}" needs full paths, not ${value}`);
        return GLib.canonicalize_filename(path, null);
    });
}

/** Reads the user's chosen folders. No file yet means none chosen. */
export function loadConfig() {
    const file = Gio.File.new_for_path(
        GLib.build_filenamev([GLib.get_user_config_dir(), 'mitoshi-cleaner', 'config.json']));
    if (!file.query_exists(null))
        return {projectFolders: [], ignore: []};

    const [, contents] = file.load_contents(null);
    const config = JSON.parse(new TextDecoder().decode(contents));
    return {
        projectFolders: absolutePaths(config.projectFolders ?? [], 'projectFolders'),
        ignore: absolutePaths(config.ignore ?? [], 'ignore'),
    };
}
