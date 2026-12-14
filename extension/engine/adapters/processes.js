import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

function read(path) {
    // Processes end while we look, and other users' processes are closed to us.
    try {
        const [, contents] = GLib.file_get_contents(path);
        return new TextDecoder().decode(contents);
    } catch {
        return '';
    }
}

function workingDirectory(path) {
    try {
        return GLib.file_read_link(path);
    } catch {
        return null;
    }
}

/**
 * The folders and arguments of the processes running now, except this one. Take
 * the snapshot before starting programs that are given the paths being checked.
 *
 * @returns {string[]}
 */
export function processPaths() {
    const own = new Gio.Credentials().get_unix_pid();
    const entries = Gio.File.new_for_path('/proc')
        .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    const paths = [];

    let info;
    while ((info = entries.next_file(null)) !== null) {
        const pid = Number(info.get_name());
        if (!Number.isInteger(pid) || pid === own)
            continue;
        const directory = workingDirectory(`/proc/${pid}/cwd`);
        if (directory !== null)
            paths.push(directory);
        for (const argument of read(`/proc/${pid}/cmdline`).split('\0'))
            // `--root=/path` names a folder as much as `/path` does.
            paths.push(argument.slice(argument.indexOf('=') + 1));
    }
    return paths;
}
