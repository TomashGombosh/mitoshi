import GLib from 'gi://GLib';

import * as git from '../adapters/git.js';
import {findRepositories} from '../adapters/repositories.js';
import {sizeBytes} from '../adapters/size.js';
import {createFinding, Kind} from '../domain/finding.js';
import {isWithin} from '../domain/paths.js';
import {latestPullRequest, worktreeBlockers} from '../domain/worktree.js';

function mergeState(repository, {branch, head}, pullRequests) {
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

function inspect(repository, worktree, {config, pullRequests, runningPaths}) {
    const {merged, mergeCheck, pullRequest} = mergeState(repository, worktree, pullRequests);
    const blockers = worktreeBlockers({
        insideProjectFolders: isWithin(worktree.path, config.projectFolders),
        lockedInGit: worktree.lockedInGit,
        branch: worktree.branch,
        operationInProgress: git.operationInProgress(worktree.path),
        uncommittedChanges: git.hasUncommittedChanges(worktree.path),
        inUse: runningPaths.some(path => isWithin(path, [worktree.path])),
        merged,
    });
    const name = GLib.path_get_basename(repository);

    return createFinding({
        id: `worktree:${GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, worktree.path, -1)}`,
        label: `${name}: ${GLib.path_get_basename(worktree.path)}`,
        kind: Kind.PERMANENT,
        sizeBytes: sizeBytes(worktree.path),
        blockers,
        details: {
            path: worktree.path,
            repository: name,
            branch: worktree.branch,
            mergeCheck,
            pullRequest,
            ignored: git.ignoredEntries(worktree.path),
        },
    });
}

/**
 * Finds linked worktrees of the repositories in the user's project folders.
 *
 * @param {object} dependencies
 * @param {() => {projectFolders: string[], ignore: string[]}} dependencies.loadConfig
 * @param {(repository: string) => object[]|null} dependencies.pullRequests
 * @param {() => string[]} dependencies.processPaths
 */
export function worktreeCleaner({loadConfig, pullRequests, processPaths}) {
    return {
        name: 'worktrees',
        scan() {
            const config = loadConfig();
            const findings = [];
            const errors = [];
            if (config.projectFolders.length === 0)
                errors.push('No project folders are chosen yet');

            // Before any Git call, so none of them counts as using a worktree.
            const runningPaths = processPaths();
            const seen = new Set();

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
                                !isWithin(worktree.path, config.ignore) &&
                                // A deleted folder takes no space.
                                GLib.file_test(worktree.path, GLib.FileTest.IS_DIR));
                            if (candidates.length === 0)
                                return;

                            const context = {config, runningPaths, pullRequests: pullRequests(main.path)};
                            for (const worktree of candidates) {
                                attempt(worktree.path, () =>
                                    findings.push(inspect(main.path, worktree, context)));
                            }
                        });
                    }
                });
            }
            return {findings, errors};
        },
    };
}
