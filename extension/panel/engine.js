import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// Reads a stream line by line until it ends, then settles with null or the error.
function eachLine(pipe, cancellable, onLine) {
    const stream = new Gio.DataInputStream({base_stream: pipe, close_base_stream: true});
    return new Promise(resolve => {
        const next = () => stream.read_line_async(GLib.PRIORITY_DEFAULT, cancellable, (_source, answer) => {
            let text;
            try {
                [text] = stream.read_line_finish_utf8(answer);
            } catch (error) {
                resolve(error);
                return;
            }
            if (text === null) {
                resolve(null);
                return;
            }
            onLine(text);
            next();
        });
        next();
    });
}

/**
 * Runs the engine without blocking the desktop and hands over each line of
 * JSON it prints as it comes.
 *
 * @param {string[]} argv
 * @param {(value: object) => void} onLine
 * @returns {{done: Promise<void>, stop: () => void}} `done` fails if the engine
 *     cannot start, fails, is stopped, or prints something that is not JSON
 */
export function engineLines(argv, onLine) {
    let process;
    try {
        process = Gio.Subprocess.new(argv,
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    } catch (error) {
        // Callers clear their busy state when the completion promise settles.
        return {done: Promise.reject(error), stop() {}};
    }
    const cancellable = new Gio.Cancellable();
    let unreadable = null;
    const said = [];

    const output = eachLine(process.get_stdout_pipe(), cancellable, text => {
        try {
            if (text.trim() !== '')
                onLine(JSON.parse(text));
        } catch (error) {
            // Keep reading, so the engine is never left waiting on a full pipe.
            unreadable ??= error;
        }
    });
    const errors = eachLine(process.get_stderr_pipe(), cancellable, text => said.push(text));
    const exited = new Promise(resolve => process.wait_async(null, (_source, answer) => {
        try {
            process.wait_finish(answer);
        } finally {
            resolve();
        }
    }));

    const done = Promise.all([output, errors, exited]).then(([readFailure]) => {
        if (cancellable.is_cancelled())
            throw new Error('Stopped');
        if (readFailure)
            throw readFailure;
        if (!process.get_successful())
            throw new Error(said.join('\n').trim() || 'The engine stopped');
        if (unreadable)
            throw unreadable;
    });

    return {
        done,
        stop() {
            cancellable.cancel();
            process.force_exit();
        },
    };
}

/**
 * The command, at the lowest processor and disk priority where the tools for
 * it are installed. The programs it starts get the same priority.
 */
export function lowPriority(argv) {
    const nice = GLib.find_program_in_path('nice');
    const ionice = GLib.find_program_in_path('ionice');
    return [
        ...nice ? [nice, '-n', '19'] : [],
        // -t runs the command even where the disk priority cannot be set.
        ...ionice ? [ionice, '-c', '3', '-t'] : [],
        ...argv,
    ];
}

/** One engine script serves streamed scans, confirmed cleanups and single program samples. */
export function panelEngine(script, run = engineLines) {
    const command = ['gjs', '-m', script];
    return {
        scan(background, onReport) {
            const argv = [...command, 'scan', '--each'];
            return run(background ? lowPriority(argv) : argv, onReport);
        },
        clean(ids, onProgress) {
            return run([...command, 'clean', '--each', ...ids], onProgress);
        },
        programs() {
            let sample;
            const running = run([...command, 'programs'], value => {
                sample = value;
            });
            const result = running.done.then(() => {
                if (!sample)
                    throw new Error('The engine returned no program readings');
                return sample;
            });
            return {result, stop: () => running.stop()};
        },
    };
}
