import Gio from 'gi://Gio';

/**
 * Starts a program and returns at once. Arguments are passed as a list, so no
 * shell interprets them. `finish` waits for the program and returns its output.
 *
 * @param {string[]} argv
 * @param {{cwd?: string, env?: Object<string, string>}} [options]
 */
export function start(argv, {cwd, env = {}} = {}) {
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
    });
    // These would point Git at another repository than the one asked for.
    for (const variable of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'])
        launcher.unsetenv(variable);
    for (const [variable, value] of Object.entries(env))
        launcher.setenv(variable, value, true);
    if (cwd)
        launcher.set_cwd(cwd);

    const process = launcher.spawnv(argv);
    // Bytes rather than a C string: NUL-separated output must stay whole.
    const decode = bytes => new TextDecoder().decode(bytes.toArray());
    const result = (stdout, stderr) => ({
        status: process.get_if_exited() ? process.get_exit_status() : -1,
        stdout: decode(stdout),
        stderr: decode(stderr),
    });
    return {
        /** @returns {{status: number, stdout: string, stderr: string}} */
        finish() {
            const [, stdout, stderr] = process.communicate(null, null);
            return result(stdout, stderr);
        },
        /**
         * Calls `done` with the result once the program ends, from the main
         * loop, which must be running.
         *
         * @param {(result: {status: number, stdout: string, stderr: string}) => void} done
         */
        finishLater(done) {
            process.communicate_async(null, null, (_source, answer) => {
                const [, stdout, stderr] = process.communicate_finish(answer);
                done(result(stdout, stderr));
            });
        },
    };
}

/** Runs a program and returns its output. */
export function run(argv, options) {
    return start(argv, options).finish();
}

/**
 * Runs the commands at the same time, at most `limit` at once, and returns
 * their results in the same order.
 *
 * @param {Array<{argv: string[], cwd?: string}>} commands
 */
export function runAll(commands, {limit = 8} = {}) {
    const results = [];
    const running = [];
    for (const {argv, ...options} of commands) {
        // A place opens when the oldest one is done.
        if (running.length === limit)
            results.push(running.shift().finish());
        running.push(start(argv, options));
    }
    return [...results, ...running.map(started => started.finish())];
}

/** Like run, but a failure is an error. */
export function output(argv, options) {
    const result = run(argv, options);
    if (result.status !== 0)
        throw new Error(`${argv[0]} failed: ${result.stderr.trim()}`);
    return result.stdout;
}
