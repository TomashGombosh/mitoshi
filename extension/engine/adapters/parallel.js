import GLib from 'gi://GLib';

import {start} from './run.js';

// What an engine scanning with one cleaner printed.
function reportOf({status, stdout, stderr}) {
    if (status !== 0)
        throw new Error(stderr.trim() || `stopped with status ${status}`);
    const {findings, errors} = JSON.parse(stdout);
    return {findings, errors: errors.map(error => error.message)};
}

const begin = command => ({prefix}) => {
    const {argv, ...options} = command(prefix);
    return start(argv, options);
};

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
    const started = cleaners.map(begin(command));
    return cleaners.map(({name}, index) => ({
        name,
        scan: () => reportOf(started[index].finish()),
    }));
}

/**
 * Scans with every cleaner at once, each in a process of its own, and gives
 * each cleaner's report to `report` as soon as that cleaner is done. Returns
 * when all are.
 *
 * @param {Array<{name: string, prefix: string}>} cleaners
 * @param {(kind: string) => {argv: string[], env?: Object<string, string>}} command
 * @param {(name: string, report: {findings: object[], errors: string[]}) => void} report
 */
export function scanEach(cleaners, command, report) {
    const loop = new GLib.MainLoop(null, false);
    let running = cleaners.length;
    let failure = null;
    cleaners.map(begin(command)).forEach((started, index) => started.finishLater(result => {
        try {
            let outcome;
            try {
                outcome = reportOf(result);
            } catch (error) {
                // A failed check is reported, never shown as nothing found.
                outcome = {findings: [], errors: [error.message]};
            }
            report(cleaners[index].name, outcome);
        } catch (error) {
            failure ??= error;
        } finally {
            running--;
            if (running === 0)
                loop.quit();
        }
    }));
    if (running > 0)
        loop.run();
    if (failure)
        throw failure;
}
