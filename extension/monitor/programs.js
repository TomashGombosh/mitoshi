import Gio from 'gi://Gio';

/**
 * Asks the engine, in its own process, which programs use the most processor
 * and memory: reading every process takes longer than a frame of the desktop.
 *
 * @param {string} engine path of the engine's main.js
 * @returns {{result: Promise<{cpu: object[], memory: object[]}>, stop: () => void}}
 */
export function busiestPrograms(engine) {
    const process = Gio.Subprocess.new(['gjs', '-m', engine, 'programs'],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    const result = new Promise((resolve, reject) => {
        process.communicate_utf8_async(null, null, (source, answer) => {
            try {
                const [, stdout, stderr] = source.communicate_utf8_finish(answer);
                if (!source.get_successful())
                    throw new Error(stderr.trim() || 'The engine stopped');
                resolve(JSON.parse(stdout));
            } catch (error) {
                reject(error);
            }
        });
    });
    return {result, stop: () => process.force_exit()};
}
