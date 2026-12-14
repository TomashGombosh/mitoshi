import {scan} from './scan.js';

/**
 * Removes the items the user ticked. Ids are looked up in a fresh scan, and each
 * cleaner checks its item again before removing it. One failure does not stop
 * the rest.
 *
 * @param {Array<{name: string, scan: () => object,
 *     remove: (finding: object) => {removed: boolean, reason?: string, freedBytes?: number}}>} cleaners
 * @param {string[]} ids
 */
export async function clean(cleaners, ids) {
    const found = new Map();
    const errors = [];
    for (const cleaner of cleaners) {
        const report = await scan([cleaner]);
        errors.push(...report.errors);
        for (const finding of report.findings)
            found.set(finding.id, {cleaner, finding});
    }

    const removed = [];
    const skipped = [];
    for (const id of new Set(ids)) {
        if (!found.has(id)) {
            skipped.push({id, reason: 'not found: it changed or was removed since the scan'});
            continue;
        }
        const {cleaner, finding} = found.get(id);
        const {label} = finding;
        if (finding.blockers.length > 0) {
            skipped.push({id, label, reason: finding.blockers.join(', ')});
            continue;
        }
        try {
            const result = await cleaner.remove(finding);
            if (result.removed)
                removed.push({id, label, freedBytes: result.freedBytes});
            else
                skipped.push({id, label, reason: result.reason});
        } catch (error) {
            skipped.push({id, label, reason: error.message});
        }
    }

    const freedBytes = removed.reduce((total, item) => total + item.freedBytes, 0);
    return {removed, skipped, freedBytes, errors};
}
