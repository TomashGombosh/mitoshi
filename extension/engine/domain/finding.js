export const Kind = Object.freeze({
    REBUILDABLE: 'rebuildable',
    PERMANENT: 'permanent',
    // Shown so the user can look at it. Mitoshi never removes it.
    REPORT: 'report',
});

/**
 * Something a cleaner found that could be removed.
 *
 * @param {object} fields
 * @param {string} fields.id stable identifier; the interface passes this, never a path
 * @param {string} fields.label what the user reads
 * @param {string} fields.kind one of Kind
 * @param {number} fields.sizeBytes space that removing it would free
 * @param {string[]} [fields.blockers] why it must not be removed
 * @param {object} [fields.details] facts to show the user
 */
export function createFinding({id, label, kind, sizeBytes, blockers = [], details = {}}) {
    if (!id)
        throw new Error('A finding needs an id');
    if (!label)
        throw new Error(`Finding ${id} needs a label`);
    if (!Object.values(Kind).includes(kind))
        throw new Error(`Finding ${id} has an unknown kind: ${kind}`);
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0)
        throw new Error(`Finding ${id} has an invalid size: ${sizeBytes}`);

    return Object.freeze({id, label, kind, sizeBytes, blockers, details});
}

/** Permanent and blocked items are never ticked for the user. */
export function mayBePreselected(finding) {
    return finding.kind === Kind.REBUILDABLE && finding.blockers.length === 0;
}
