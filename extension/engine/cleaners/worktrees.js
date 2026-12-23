import {createFinding, Kind} from '../domain/finding.js';
import {isWithin, leftAlone} from '../domain/paths.js';
import {isUntouched, latestPullRequest, worktreeBlockers} from '../domain/worktree.js';

function mergeState(repository, {branch, head}, pullRequests, git) {
    const pullRequest = pullRequests && latestPullRequest(pullRequests, branch);
    if (!pullRequest) {
        return {
            merged: git.mergedIntoDefaultBranch(repository, head),
            mergeCheck: 'history',
            pullRequest: null,
        };
    }
    // Commits added after the merge would not be in the pull request's head.
    const merged = pullRequest.state === 'MERGED' &&
        (head === pullRequest.headRefOid || git.isAncestor(repository, head, pullRequest.headRefOid));
    return {merged, mergeCheck: 'pull request', pullRequest: pullRequest.number};
}

function inspect(repository, worktree, {git, findingId, sizeBytes, basename, changedSince},
    {config, pullRequests, processPaths, now}) {
    const size = sizeBytes(worktree.path);
    const {merged, mergeCheck, pullRequest} = mergeState(repository, worktree, pullRequests, git);
    const ignored = git.ignoredEntries(worktree.path);
    // Unsaved work and running processes are read last, closest to any removal.
    const blockers = worktreeBlockers({
        insideProjectFolders: isWithin(worktree.path, config.projectFolders),
        lockedInGit: worktree.lockedInGit,
        branch: worktree.branch,
        containsCheckout: git.containsCheckout(worktree.path),
        operationInProgress: git.operationInProgress(worktree.path),
        uncommittedChanges: git.hasUncommittedChanges(worktree.path),
        inUse: processPaths().some(path => isWithin(path, [worktree.path])),
        merged,
    });
    const name = basename(repository);
    return createFinding({
        // The id stands for what the user saw: new commits or ignored files change it.
        id: findingId('worktree', worktree.path, worktree.head, worktree.branch, ignored),
        label: `${name}: ${basename(worktree.path)}`,
        kind: Kind.PERMANENT,
        sizeBytes: size,
        effect: ignored.length === 0
            ? 'Deletes the checkout. The branch and stashes stay.'
            : `Deletes the checkout, including ${ignored.length} ignored ${ignored.length === 1 ? 'file or folder' : 'files or folders'} ` +
                'that Git cannot bring back. The branch and stashes stay.',
        blockers,
        details: {
            path: worktree.path,
            repository: name,
            branch: worktree.branch,
            mergeCheck,
            pullRequest,
            ignored,
            untouched: isUntouched({
                merged,
                lastCommit: git.lastCommitTime(worktree.path),
                changedSince: since => changedSince(worktree.path, since),
            }, now()),
        },
    });
}

/**
 * Finds and removes linked worktrees of the repositories in the user's project
 * folders.
 *
 * @param {object} dependencies
 * @param {() => {projectFolders: string[], ignore: string[]}} dependencies.loadConfig `ignore`
 *     also without links
 * @param {(path: string) => string} dependencies.realPath
 * @param {(repositories: string[]) => Array<object[]|null>} dependencies.pullRequests the pull
 *     requests of each repository, in the same order
 * @param {() => string[]} dependencies.processPaths
 * @param {() => number} dependencies.now epoch seconds
 */
export function worktreeCleaner({changedSince, git, findingId, findRepositories, sizeBytes, basename, isDirectory,
    realPath, loadConfig, pullRequests, processPaths, now}) {
    // Where each finding of the last scan is, so removal never takes a path as input.
    const located = new Map();
    const operations = {git, findingId, sizeBytes, basename, changedSince};
    // Git remembers where a worktree was added, which may by now be through a link.
    const isKept = (path, {ignore}) => leftAlone(realPath(path), ignore);

    return {
        name: 'worktrees',
        prefix: 'worktree',
        scan() {
            const config = loadConfig();
            const findings = [];
            const errors = [];
            if (config.projectFolders.length === 0)
                errors.push('No project folders are chosen yet');

            const seen = new Set();
            const repositories = [];
            // One look at the running processes serves the whole scan.
            const running = processPaths();
            located.clear();

            const attempt = (subject, action) => {
                try {
                    action();
                } catch (error) {
                    errors.push(`${subject}: ${error.message}`);
                }
            };

            for (const folder of config.projectFolders) {
                attempt(folder, () => {
                    for (const checkout of findRepositories(folder)) {
                        attempt(checkout, () => {
                            // Several checkouts can belong to one repository.
                            const common = git.commonDirectory(checkout);
                            if (seen.has(common))
                                return;
                            seen.add(common);

                            const [main, ...linked] = git.worktrees(checkout);
                            const candidates = linked.filter(worktree =>
                                !isKept(worktree.path, config) &&
                                // A deleted folder takes no space.
                                isDirectory(worktree.path));
                            if (candidates.length > 0)
                                repositories.push({repository: main.path, candidates});
                        });
                    }
                });
            }

            const answers = pullRequests(repositories.map(({repository}) => repository));
            repositories.forEach(({repository, candidates}, index) => {
                const context = {config, processPaths: () => running, pullRequests: answers[index], now};
                for (const worktree of candidates) {
                    attempt(worktree.path, () => {
                        const finding = inspect(repository, worktree, operations, context);
                        located.set(finding.id, {repository, path: worktree.path});
                        findings.push(finding);
                    });
                }
            });
            return {findings, errors};
        },
        remove(finding) {
            const skip = reason => ({removed: false, reason});
            const target = located.get(finding.id);
            if (!target)
                return skip('not found by the last scan');

            const {repository, path} = target;
            const worktree = git.worktrees(repository).slice(1).find(other => other.path === path);
            const config = loadConfig();
            if (!worktree || isKept(path, config))
                return skip('no longer a worktree to clean');

            const current = inspect(repository, worktree, operations,
                {config, processPaths, pullRequests: pullRequests([repository])[0], now});
            if (current.blockers.length > 0)
                return skip(current.blockers.join(', '));
            if (current.id !== finding.id)
                return skip('changed since it was checked');

            git.removeWorktree(repository, path);
            return {removed: true, freedBytes: current.sizeBytes};
        },
    };
}
