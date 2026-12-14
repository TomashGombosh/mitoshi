import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {output, run} from './run.js';

// Read only: never refresh the index, and never start a repository's file
// system monitor program.
const git = (directory, ...args) =>
    ['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', directory, ...args];

const splitNul = text => text.split('\0').filter(part => part !== '');

export function commonDirectory(directory) {
    return output(git(directory, 'rev-parse', '--path-format=absolute', '--git-common-dir')).trim();
}

/** Every worktree of the repository, the main one first. */
export function worktrees(directory) {
    const fields = output(git(directory, 'worktree', 'list', '--porcelain', '-z')).split('\0');
    const list = [];
    let current = null;
    for (const field of fields) {
        const [key, ...rest] = field.split(' ');
        const value = rest.join(' ');
        if (key === 'worktree') {
            current = {path: value, head: null, branch: null, lockedInGit: false};
            list.push(current);
        } else if (key === 'HEAD') {
            current.head = value;
        } else if (key === 'branch') {
            current.branch = value.replace('refs/heads/', '');
        } else if (key === 'locked') {
            current.lockedInGit = true;
        }
    }
    return list;
}

export function hasUncommittedChanges(worktree) {
    // Spelled out, because a user's configuration can hide untracked files.
    return output(git(worktree, 'status', '--porcelain', '-z',
        '--untracked-files=normal', '--ignore-submodules=none')) !== '';
}

/** Ignored files and folders: removing the worktree deletes them too. */
export function ignoredEntries(worktree) {
    return splitNul(output(git(worktree, 'ls-files', '-z', '--others', '--ignored',
        '--exclude-standard', '--directory')));
}

/**
 * Whether another checkout lies inside, for example in an ignored folder. Git
 * calls the outer worktree clean, and removing it would delete the inner one.
 * Downloaded dependencies and modules are not counted.
 */
export function containsCheckout(worktree) {
    return output(['find', worktree, '-mindepth', '1',
        '(', '-name', 'node_modules', '-o', '-name', '.terraform', ')', '-prune', '-o',
        '-name', '.git', '!', '-samefile', `${worktree}/.git`, '-print', '-quit']) !== '';
}

export function operationInProgress(worktree) {
    const gitDirectory = output(git(worktree, 'rev-parse', '--absolute-git-dir')).trim();
    return ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-merge', 'rebase-apply']
        .some(name => Gio.File.new_for_path(GLib.build_filenamev([gitDirectory, name])).query_exists(null));
}

export function isAncestor(directory, ancestor, descendant) {
    // Status 1 means "no"; anything else, such as an unknown commit, is also not proof.
    return run(git(directory, 'merge-base', '--is-ancestor', ancestor, descendant)).status === 0;
}

/**
 * Removes a linked worktree. Never forced, so Git refuses one with changes; the
 * branch and stashes stay.
 */
export function removeWorktree(repository, path) {
    // Git hides untracked files from its own check if the user's settings do.
    output(['git', '-c', 'core.fsmonitor=false', '-c', 'status.showUntrackedFiles=normal',
        '-C', repository, 'worktree', 'remove', '--', path]);
}

/**
 * Whether the default branch took `head` in through a merge commit. A new branch
 * without commits of its own sits on the first-parent line, so it does not count.
 */
export function mergedIntoDefaultBranch(directory, head) {
    const ref = run(git(directory, 'symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'));
    if (ref.status !== 0)
        return false;
    const defaultBranch = ref.stdout.trim();
    if (!isAncestor(directory, head, defaultBranch))
        return false;
    return !output(git(directory, 'rev-list', '--first-parent', defaultBranch)).split('\n').includes(head);
}
