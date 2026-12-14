import GLib from 'gi://GLib';

import {run} from './run.js';

/**
 * The repository's pull requests, or null when they can't be read: no `gh`,
 * not signed in, offline, or not on GitHub.
 */
export function pullRequests(directory) {
    if (!GLib.find_program_in_path('gh'))
        return null;
    const result = run(['gh', 'pr', 'list', '--state', 'all', '--limit', '500',
        '--json', 'number,state,headRefName,headRefOid,isCrossRepository'], {cwd: directory});
    return result.status === 0 ? JSON.parse(result.stdout) : null;
}
