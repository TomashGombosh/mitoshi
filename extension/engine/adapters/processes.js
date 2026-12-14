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

// Where a link under /proc points.
function linkTarget(path) {
    try {
        return GLib.file_read_link(path);
    } catch {
        return null;
    }
}

// Every process but this one.
function processIds() {
    const own = new Gio.Credentials().get_unix_pid();
    const entries = Gio.File.new_for_path('/proc')
        .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    const ids = [];
    let info;
    while ((info = entries.next_file(null)) !== null) {
        const pid = Number(info.get_name());
        if (Number.isInteger(pid) && pid !== own)
            ids.push(pid);
    }
    return ids;
}

const commandLine = pid => read(`/proc/${pid}/cmdline`).split('\0');

/** The arguments of each running process. */
export function processCommands() {
    return processIds().map(pid => commandLine(pid).filter(argument => argument !== ''));
}

/** The files and folders that running processes hold open. */
export function openPaths() {
    const paths = [];
    for (const pid of processIds()) {
        try {
            const descriptors = Gio.File.new_for_path(`/proc/${pid}/fd`)
                .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
            let info;
            while ((info = descriptors.next_file(null)) !== null) {
                const target = linkTarget(`/proc/${pid}/fd/${info.get_name()}`);
                if (target !== null)
                    paths.push(target);
            }
        } catch {
            // Ended meanwhile, or another user's process.
        }
    }
    return paths;
}

/**
 * The folders and arguments of the processes running now, except this one. Take
 * the snapshot before starting programs that are given the paths being checked.
 *
 * @returns {string[]}
 */
export function processPaths() {
    const paths = [];
    for (const pid of processIds()) {
        const directory = linkTarget(`/proc/${pid}/cwd`);
        if (directory !== null)
            paths.push(directory);
        for (const argument of commandLine(pid))
            // `--root=/path` names a folder as much as `/path` does.
            paths.push(argument.slice(argument.indexOf('=') + 1));
    }
    return paths;
}
