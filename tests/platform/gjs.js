// What the tests need from the system, with GJS. platform/node.js has the same for Node.js.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const credentials = new Gio.Credentials();

export const ownId = () => credentials.get_unix_pid();
export const ownUser = () => credentials.get_unix_user();
export const processors = () => GLib.get_num_processors();
export const seconds = () => GLib.get_monotonic_time() / 1000000;

export const variable = name => GLib.getenv(name);
export const setVariable = (name, value) => GLib.setenv(name, value, true);

export const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

/** The path of a file, named from the module at `base`. */
export const fileFrom = (base, relative) =>
    GLib.filename_from_uri(GLib.uri_resolve_relative(base, relative, GLib.UriFlags.NONE))[0];

export const temporaryFolder = () => GLib.Dir.make_tmp('mitoshi-test-XXXXXX');
export const removeAll = path =>
    Gio.Subprocess.new(['rm', '-rf', '--', path], Gio.SubprocessFlags.NONE).wait(null);
export const makeFolder = path => GLib.mkdir_with_parents(path, 0o755);
export const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
export const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
export const link = (path, target) => Gio.File.new_for_path(path).make_symbolic_link(target, null);

export function write(path, text) {
    makeFolder(GLib.path_get_dirname(path));
    GLib.file_set_contents(path, text);
}

export function startProgram(argv, {cwd, stdin} = {}) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    if (cwd)
        launcher.set_cwd(cwd);
    if (stdin)
        launcher.set_stdin_file_path(stdin);
    const process = launcher.spawnv(argv);
    return {
        pid: process.get_identifier(),
        stop() {
            process.force_exit();
            process.wait(null);
        },
    };
}
