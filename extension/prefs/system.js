import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {realPath} from '../engine/adapters/folders.js';

Gio._promisify(Gtk.FileDialog.prototype, 'select_folder');

/** Asks the engine, in its own process, so the window stays responsive. */
export function suggestions(engine) {
    return new Promise((resolve, reject) => {
        const process = Gio.Subprocess.new(['gjs', '-m', engine, 'suggest'],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        process.communicate_utf8_async(null, null, (source, result) => {
            try {
                const [, stdout, stderr] = source.communicate_utf8_finish(result);
                if (!source.get_successful())
                    throw new Error(stderr.trim());
                resolve(JSON.parse(stdout).folders);
            } catch (error) {
                reject(error);
            }
        });
    });
}

/** The folder the user picks, without links, or null if the dialog is closed. */
export async function chooseFolder(window) {
    const dialog = new Gtk.FileDialog({title: 'Choose a folder', modal: true});
    let folder;
    try {
        folder = await dialog.select_folder(window, null);
    } catch (error) {
        if (error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
            return null;
        throw error;
    }
    const path = folder.get_path();
    if (path === null)
        throw new Error('Choose a folder on this computer');
    return realPath(path);
}
