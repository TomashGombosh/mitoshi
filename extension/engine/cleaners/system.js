import {findingId} from '../adapters/identity.js';
import {createFinding, Kind} from '../domain/finding.js';
import {HELPER_DOWNLOAD, helperProblem, helperResults, KEEP_LOGS_SECONDS, listed, needsSetup}
    from '../domain/system.js';

const total = entries => entries.reduce((sum, entry) => sum + entry.sizeBytes, 0);

/**
 * Old snap versions, system logs older than two weeks and downloaded package
 * files: one item each. Only the root helper removes them, all in one run, so
 * the password is asked for once. Without the helper they are shown, locked,
 * with how to get it.
 *
 * @param {object} dependencies
 * @param {ReturnType<import('../adapters/system.js').systemTool>} dependencies.system
 * @param {() => number} dependencies.now seconds since 1970
 */
export function systemCleaner({system, now}) {
    function inspect() {
        const problem = helperProblem(system.installed());
        const blockers = problem === null ? [] : [problem];
        const details = action => ({
            action,
            needsPassword: true,
            ...needsSetup(problem) && {setup: HELPER_DOWNLOAD},
        });
        const findings = [];
        const errors = [];
        // One part that cannot be checked must not hide the others.
        const look = find => {
            try {
                return find() ?? [];
            } catch (error) {
                errors.push(error.message);
                return [];
            }
        };

        const snaps = look(() => system.oldSnaps());
        if (snaps.length > 0) {
            const names = [...new Set(snaps.map(snap => snap.name))];
            findings.push(createFinding({
                id: findingId('system', 'snaps', snaps.map(({name, revision}) => [name, revision])),
                label: `Old snap versions (${snaps.length})`,
                kind: Kind.PERMANENT,
                sizeBytes: total(snaps),
                effect: `Removes the earlier versions snap keeps of ${listed(names)}. ` +
                    'You can no longer go back to them.',
                blockers,
                details: {...details('snaps'), versions: snaps.map(({name, revision}) => `${name} ${revision}`)},
            }));
        }

        const logs = look(() => system.archivedJournals())
            .filter(file => now() - file.modified > KEEP_LOGS_SECONDS);
        if (logs.length > 0) {
            findings.push(createFinding({
                id: findingId('system', 'logs', logs.map(file => file.name).sort()),
                label: 'System logs older than 2 weeks',
                kind: Kind.PERMANENT,
                sizeBytes: total(logs),
                effect: 'Deletes system log entries older than 2 weeks. They cannot be read again.',
                blockers,
                details: details('logs'),
            }));
        }

        const packages = look(() => system.packageFiles());
        if (packages.length > 0) {
            findings.push(createFinding({
                id: findingId('system', 'packages', packages.map(file => file.name).sort()),
                label: `Downloaded package files (${packages.length})`,
                kind: Kind.REBUILDABLE,
                sizeBytes: total(packages),
                effect: 'apt downloads them again if it needs them.',
                blockers,
                // A cache: it fills again by itself.
                details: {...details('packages'), cache: true},
            }));
        }
        return {findings, errors};
    }

    /**
     * Removes the items in one run of the helper.
     *
     * @returns {Map<string, {removed: boolean, reason?: string, freedBytes?: number}>} by id
     */
    function removeTogether(findings) {
        const current = new Map(inspect().findings.map(finding => [finding.id, finding]));
        const results = new Map();
        const ready = [];
        for (const {id} of findings) {
            const finding = current.get(id);
            if (!finding)
                results.set(id, {removed: false, reason: 'changed since it was checked'});
            else if (finding.blockers.length > 0)
                results.set(id, {removed: false, reason: finding.blockers.join(', ')});
            else
                ready.push(finding);
        }
        if (ready.length === 0)
            return results;

        const actions = ready.map(finding => finding.details.action);
        const done = helperResults(actions, system.runHelper(actions));
        const left = new Map(inspect().findings.map(finding => [finding.details.action, finding.sizeBytes]));
        for (const finding of ready) {
            const {done: removed, reason} = done.get(finding.details.action);
            const freedBytes = Math.max(0, finding.sizeBytes - (left.get(finding.details.action) ?? 0));
            results.set(finding.id, removed ? {removed, freedBytes} : {removed, reason, freedBytes});
        }
        return results;
    }

    return {
        name: 'system files',
        prefix: 'system',
        scan: inspect,
        removeTogether,
        remove: finding => removeTogether([finding]).get(finding.id),
    };
}
