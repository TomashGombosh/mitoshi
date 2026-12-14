import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {output, run} from './run.js';

/**
 * Folders under `root` with one of the names, and Terraform provider folders.
 * Symbolic links are not followed, and nothing inside a match is searched.
 */
export function findFolders(root, names) {
    const byName = names.flatMap(name => ['-o', '-name', name]).slice(1);
    const result = run(['find', root,
        '-name', '.git', '-prune', '-o',
        '-path', '*/.terraform/modules', '-prune', '-o',
        '-type', 'd', '(', ...byName, '-o', '-path', '*/.terraform/providers', ')', '-prune', '-print0']);

    return {
        folders: result.stdout.split('\0').filter(path => path !== ''),
        // Unreadable folders: what was found still counts.
        error: result.status === 0 ? null : result.stderr.trim(),
    };
}

export function isFolder(path) {
    return Gio.File.new_for_path(path)
        .query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY;
}

export function namesIn(path) {
    const entries = Gio.File.new_for_path(path)
        .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    const names = [];
    let info;
    while ((info = entries.next_file(null)) !== null)
        names.push(info.get_name());
    return names;
}

export function containsGitEntry(path) {
    return output(['find', path, '-mindepth', '1', '-name', '.git', '-print', '-quit']) !== '';
}

/**
 * Whether a file under `root` changed after `since`, in epoch seconds. Folder
 * times are not counted: removing one leftover changes its parent's time.
 */
export function changedSince(root, since) {
    return output(['find', root, '-name', '.git', '-prune', '-o',
        '!', '-type', 'd', '-newermt', `@${Math.floor(since)}`, '-print', '-quit']) !== '';
}

export function removeFolder(path) {
    if (!GLib.path_is_absolute(path) || !isFolder(path))
        throw new Error(`Not a folder: ${path}`);
    output(['rm', '--recursive', '--force', '--one-file-system', '--', path]);
}
