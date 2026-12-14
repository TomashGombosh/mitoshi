import Gio from 'gi://Gio';

/**
 * Runs a program and returns its output. Arguments are passed as a list, so no
 * shell interprets them.
 *
 * @param {string[]} argv
 * @param {{cwd?: string}} [options]
 * @returns {{status: number, stdout: string, stderr: string}}
 */
export function run(argv, {cwd} = {}) {
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
    });
    // These would point Git at another repository than the one asked for.
    for (const variable of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'])
        launcher.unsetenv(variable);
    if (cwd)
        launcher.set_cwd(cwd);

    const process = launcher.spawnv(argv);
    // Bytes rather than a C string: NUL-separated output must stay whole.
    const [, stdout, stderr] = process.communicate(null, null);
    const decode = bytes => new TextDecoder().decode(bytes.toArray());

    return {
        status: process.get_if_exited() ? process.get_exit_status() : -1,
        stdout: decode(stdout),
        stderr: decode(stderr),
    };
}

/** Like run, but a failure is an error. */
export function output(argv, options) {
    const result = run(argv, options);
    if (result.status !== 0)
        throw new Error(`${argv[0]} failed: ${result.stderr.trim()}`);
    return result.stdout;
}
