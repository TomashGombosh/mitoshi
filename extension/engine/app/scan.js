/**
 * Runs every cleaner and collects what they found. A cleaner that fails is
 * reported in `errors`, so a failed check never looks like "nothing to clean".
 * A cleaner also returns the parts it could not check in its own `errors`.
 *
 * @param {Array<{name: string,
 *     scan: () => {findings: object[], errors: string[]}}>} cleaners
 * @param {Set<string>} [seen] IDs already reported during this cleanup
 */
export async function scan(cleaners, seen = new Set()) {
    const results = await Promise.allSettled(cleaners.map(async cleaner => cleaner.scan()));
    const findings = [];
    const errors = [];

    results.forEach((result, index) => {
        const {name} = cleaners[index];
        if (result.status === 'rejected') {
            errors.push({cleaner: name, message: String(result.reason?.message ?? result.reason)});
            return;
        }
        errors.push(...result.value.errors.map(message => ({cleaner: name, message})));
        for (const finding of result.value.findings) {
            registerFinding(seen, finding.id);
            findings.push(finding);
        }
    });

    return {findings, errors};
}

/** Each ID must identify exactly one finding before cleanup can use it. */
export function registerFinding(seen, id) {
    if (seen.has(id))
        throw new Error(`Duplicate finding id: ${id}`);
    seen.add(id);
}
