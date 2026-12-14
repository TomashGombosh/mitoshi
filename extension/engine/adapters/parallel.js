import {start} from './run.js';

/**
 * Stand-ins for cleaners that each scan in a process of their own. All the
 * processes start at once; a stand-in's scan waits for its own process and
 * returns what it found.
 *
 * @param {Array<{name: string, prefix: string}>} cleaners
 * @param {(kind: string) => {argv: string[], env?: Object<string, string>}} command
 *     how to scan with the cleaner of one kind of item
 */
export function inParallel(cleaners, command) {
    const started = cleaners.map(({prefix}) => {
        const {argv, ...options} = command(prefix);
        return start(argv, options);
    });
    return cleaners.map(({name}, index) => ({
        name,
        scan() {
            const {status, stdout, stderr} = started[index].finish();
            if (status !== 0)
                throw new Error(stderr.trim() || `stopped with status ${status}`);
            const {findings, errors} = JSON.parse(stdout);
            return {findings, errors: errors.map(error => error.message)};
        },
    }));
}
