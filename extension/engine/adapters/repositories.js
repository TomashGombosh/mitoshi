import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const MAX_DEPTH = 4;

/**
 * Folders under `root` that hold a Git checkout. Hidden folders, dependencies
 * and symbolic links are not entered, and the search stops at each checkout.
 * A folder that cannot be read is an error unless `skipUnreadable` is set.
 */
export function findRepositories(root, {skipUnreadable = false} = {}, depth = 0) {
    if (GLib.file_test(GLib.build_filenamev([root, '.git']), GLib.FileTest.EXISTS))
        return [root];
    if (depth >= MAX_DEPTH)
        return [];

    const found = [];
    try {
        const entries = Gio.File.new_for_path(root).enumerate_children(
            'standard::name,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        let info;
        while ((info = entries.next_file(null)) !== null) {
            const name = info.get_name();
            if (info.get_file_type() === Gio.FileType.DIRECTORY && !name.startsWith('.') && name !== 'node_modules') {
                found.push(...findRepositories(GLib.build_filenamev([root, name]),
                    {skipUnreadable}, depth + 1));
            }
        }
    } catch (error) {
        if (!skipUnreadable)
            throw error;
    }
    return found;
}
