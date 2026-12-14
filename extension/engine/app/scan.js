/**
 * Runs every cleaner and collects what they found. A cleaner that fails is
 * reported in `errors`, so a failed check never looks like "nothing to clean".
 * A cleaner also returns the parts it could not check in its own `errors`.
 *
 * @param {Array<{name: string,
 *     scan: () => {findings: object[], errors: string[]}}>} cleaners
 */
export async function scan(cleaners) {
    const results = await Promise.allSettled(cleaners.map(async cleaner => cleaner.scan()));
    const findings = [];
    const errors = [];
    const ids = new Set();

    results.forEach((result, index) => {
        const {name} = cleaners[index];
        if (result.status === 'rejected') {
            errors.push({cleaner: name, message: String(result.reason?.message ?? result.reason)});
            return;
        }
        errors.push(...result.value.errors.map(message => ({cleaner: name, message})));
        for (const finding of result.value.findings) {
            // Cleaning selects by id, so a duplicate could remove the wrong item.
            if (ids.has(finding.id))
                throw new Error(`Duplicate finding id: ${finding.id}`);
            ids.add(finding.id);
            findings.push(finding);
        }
    });

    return {findings, errors};
}
