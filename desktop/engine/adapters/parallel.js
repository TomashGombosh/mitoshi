import {start} from './run.js';

/** Tells an engine which engine started it, so that their helpers count as Mitoshi's. */
export const ENGINE_VARIABLE = 'MITOSHI_ENGINE_PID';

// What an engine scanning with one cleaner printed.
async function reportOf({prefix}, command) {
    const {argv, ...options} = command(prefix);
    const {status, stdout, stderr} = await start(argv, options);
    if (status !== 0)
        throw new Error(stderr.trim() || `stopped with status ${status}`);
    const {findings, errors} = JSON.parse(stdout);
    return {findings, errors: errors.map(error => error.message)};
}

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
    return cleaners.map(cleaner => {
        const report = reportOf(cleaner, command);
        // A failure is for whoever calls `scan`, however late.
        report.catch(() => {});
        return {name: cleaner.name, scan: () => report};
    });
}

/**
 * Scans with every cleaner at once, each in a process of its own, and gives
 * each cleaner's report to `report` as soon as that cleaner is done. Ends when
 * all are.
 *
 * @param {Array<{name: string, prefix: string}>} cleaners
 * @param {(kind: string) => {argv: string[], env?: Object<string, string>}} command
 * @param {(name: string, report: {findings: object[], errors: string[]}) => void} report
 */
export async function scanEach(cleaners, command, report) {
    const scans = await Promise.allSettled(cleaners.map(async cleaner => {
        let outcome;
        try {
            outcome = await reportOf(cleaner, command);
        } catch (error) {
            // A failed check is reported, never shown as nothing found.
            outcome = {findings: [], errors: [error.message]};
        }
        report(cleaner.name, outcome);
    }));
    const failed = scans.find(({status}) => status === 'rejected');
    if (failed)
        throw failed.reason;
}
