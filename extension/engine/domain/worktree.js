/**
 * Decides whether a linked worktree may be removed. Pure rules: the facts are
 * gathered elsewhere.
 *
 * @param {object} facts
 * @param {boolean} facts.insideProjectFolders
 * @param {boolean} facts.lockedInGit
 * @param {string|null} facts.branch null when HEAD is detached
 * @param {boolean} facts.operationInProgress merge, rebase, cherry-pick or bisect
 * @param {boolean} facts.uncommittedChanges
 * @param {boolean} facts.containsCheckout another Git checkout lies inside
 * @param {boolean} facts.inUse
 * @param {boolean} facts.merged
 * @returns {string[]} why it must not be removed; empty when it may be
 */
export function worktreeBlockers(facts) {
    const blockers = [];
    if (!facts.insideProjectFolders)
        blockers.push('outside your project folders');
    if (facts.lockedInGit)
        blockers.push('locked in Git');
    if (facts.branch === null)
        blockers.push('not on a branch');
    if (facts.operationInProgress)
        blockers.push('has a merge or rebase in progress');
    if (facts.uncommittedChanges)
        blockers.push('has uncommitted changes');
    if (facts.containsCheckout)
        blockers.push('contains another Git checkout');
    if (facts.inUse)
        blockers.push('in use');
    if (!facts.merged)
        blockers.push('not merged');
    return blockers;
}

/**
 * The newest pull request from this repository for a branch, or null.
 *
 * @param {Array<{number: number, state: string, headRefName: string, headRefOid: string,
 *     isCrossRepository: boolean}>} pullRequests
 * @param {string} branch
 */
export function latestPullRequest(pullRequests, branch) {
    // A fork may use the same branch name for unrelated work.
    const own = pullRequests.filter(pr => !pr.isCrossRepository && pr.headRefName === branch);
    return own.sort((a, b) => b.number - a.number)[0] ?? null;
}

/** Unmerged worktrees left this long are pointed out, though never offered. */
export const UNTOUCHED_DAYS = 30;

/**
 * Whether an unmerged worktree has been left alone: no commit and no changed
 * file for UNTOUCHED_DAYS. Merged ones are offered anyway, so age says nothing.
 *
 * @param {object} facts
 * @param {boolean} facts.merged
 * @param {number} facts.lastCommit epoch seconds
 * @param {(since: number) => boolean} facts.changedSince whether a file changed after a time
 * @param {number} now epoch seconds
 */
export function isUntouched({merged, lastCommit, changedSince}, now) {
    const since = now - UNTOUCHED_DAYS * 24 * 60 * 60;
    // The commit is checked first: walking a large checkout takes time.
    return !merged && lastCommit < since && !changedSince(since);
}
