/**
 * Whether `pid` is `engine` or was started by it, directly or through others.
 *
 * @param {number} pid
 * @param {number} engine
 * @param {Map<number, number>} parents each process's parent
 */
export function startedBy(pid, engine, parents) {
    const seen = new Set();
    for (let at = pid; at > 0 && !seen.has(at); at = parents.get(at) ?? 0) {
        if (at === engine)
            return true;
        seen.add(at);
    }
    return false;
}
