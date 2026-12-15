import {Kind} from '../domain/finding.js';
import {scan} from './scan.js';

/**
 * Removes the items the user ticked. Ids are looked up in a fresh scan, and each
 * cleaner checks its item again before removing it. One failure does not stop
 * the rest.
 *
 * A cleaner with `removeTogether` gets all its items at once when the first
 * of them is due, such as system files that share one password prompt.
 *
 * @param {Array<{name: string, prefix: string, scan: () => object,
 *     remove?: (finding: object) => {removed: boolean, reason?: string, freedBytes?: number},
 *     removeTogether?: (findings: object[]) => Map<string, {removed: boolean, reason?: string,
 *         freedBytes?: number}>}>} cleaners
 * @param {string[]} ids
 * @param {(event: object) => void} [progress] told when the check starts, and
 *     before and after each item
 */
export async function clean(cleaners, ids, progress = () => {}) {
    const found = new Map();
    const seen = new Set();
    const errors = [];
    progress({event: 'checking'});
    // Only the cleaners that own one of the ids need to look again.
    for (const cleaner of cleaners.filter(({prefix}) => ids.some(id => id.startsWith(`${prefix}:`)))) {
        const report = await scan([cleaner], seen);
        errors.push(...report.errors);
        for (const finding of report.findings)
            found.set(finding.id, {cleaner, finding});
    }

    // In the cleaners' order, whatever order the ids came in: a worktree goes
    // before its build folders, which would otherwise change what the user saw.
    // Unknown ids come last.
    const rank = id => found.has(id) ? cleaners.indexOf(found.get(id).cleaner) : cleaners.length;
    const removed = [];
    const skipped = [];
    const order = [...new Set(ids)].sort((a, b) => rank(a) - rank(b));
    const skip = item => {
        skipped.push(item);
        progress({event: 'skipped', ...item});
    };
    const ready = id => found.has(id) && found.get(id).finding.kind !== Kind.REPORT &&
        found.get(id).finding.blockers.length === 0;
    // One attempt for each such cleaner: a failure is every item's, never a second password prompt.
    const together = new Map();
    const removeWith = async (cleaner, finding) => {
        if (!cleaner.removeTogether)
            return cleaner.remove(finding);
        if (!together.has(cleaner)) {
            const findings = order.filter(id => ready(id) && found.get(id).cleaner === cleaner)
                .map(id => found.get(id).finding);
            together.set(cleaner, Promise.resolve().then(() => cleaner.removeTogether(findings)));
        }
        const results = await together.get(cleaner);
        return results.get(finding.id) ?? {removed: false, reason: 'the cleaner did not say what it did'};
    };
    for (const [index, id] of order.entries()) {
        if (!found.has(id)) {
            skip({id, reason: 'not found: it changed or was removed since the scan'});
            continue;
        }
        const {cleaner, finding} = found.get(id);
        const {label} = finding;
        if (finding.kind === Kind.REPORT) {
            skip({id, label, reason: 'Mitoshi only reports this, it never removes it'});
            continue;
        }
        if (finding.blockers.length > 0) {
            skip({id, label, reason: finding.blockers.join(', ')});
            continue;
        }
        progress({event: 'removing', id, label, index, total: order.length});
        try {
            const {removed: done, reason, freedBytes} = await removeWith(cleaner, finding);
            if (done) {
                removed.push({id, label, freedBytes});
                progress({event: 'removed', id, label, freedBytes});
            } else {
                // A removal can fail part of the way and still have freed space.
                skip({id, label, reason, ...freedBytes > 0 && {freedBytes}});
            }
        } catch (error) {
            skip({id, label, reason: error.message});
        }
    }

    const freedBytes = [...removed, ...skipped].reduce((total, item) => total + (item.freedBytes ?? 0), 0);
    return {removed, skipped, freedBytes, errors};
}
