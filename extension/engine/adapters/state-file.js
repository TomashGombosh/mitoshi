import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'make_directory_async');
Gio._promisify(Gio.File.prototype, 'set_attributes_async');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

export async function readFile(file, cancellable) {
    try {
        const [contents] = await file.load_contents_async(cancellable);
        return contents;
    } catch (error) {
        if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            return null;
        throw error;
    }
}

async function ensureDirectory(directory, cancellable) {
    try {
        await directory.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable);
    } catch (error) {
        if (!(error instanceof GLib.Error))
            throw error;
        if (error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
            return;
        const parent = directory.get_parent();
        if (!parent || !error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            throw error;
        await ensureDirectory(parent, cancellable);
        await ensureDirectory(directory, cancellable);
        return;
    }

    const permissions = new Gio.FileInfo();
    permissions.set_attribute_uint32('unix::mode', 0o700);
    await directory.set_attributes_async(permissions, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
        GLib.PRIORITY_DEFAULT, null);
}

/** Write private state atomically, creating parent directories when needed. */
export async function writeState(file, state, cancellable) {
    await ensureDirectory(file.get_parent(), cancellable);
    const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(state)));
    await file.replace_contents_bytes_async(bytes, null, false,
        Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, cancellable);
}
