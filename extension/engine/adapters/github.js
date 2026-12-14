import GLib from 'gi://GLib';

import {runAll} from './run.js';

function parse(text) {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/**
 * The pull requests of each repository, in the same order. GitHub is slow to
 * answer, so every repository is asked about at once. An answer is null when
 * it can't be read: no `gh`, not signed in, offline, or not on GitHub.
 *
 * @param {string[]} directories
 */
export function pullRequests(directories) {
    if (!GLib.find_program_in_path('gh'))
        return directories.map(() => null);
    return runAll(directories.map(directory => ({
        argv: ['gh', 'pr', 'list', '--state', 'all', '--limit', '500',
            '--json', 'number,state,headRefName,headRefOid,isCrossRepository'],
        cwd: directory,
    }))).map(({status, stdout}) => status === 0 ? parse(stdout) : null);
}
