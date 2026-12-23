/**
 * Rules for the system files only the root helper may remove: old snap
 * versions, old system logs and downloaded package files.
 */

export const HELPER_PATH = '/usr/libexec/mitoshi-cleaner-helper';
export const HELPER_POLICY =
    '/usr/share/polkit-1/actions/io.github.tomashgombosh.mitoshi-cleaner.helper.policy';
export const HELPER_DOWNLOAD = 'https://github.com/TomashGombosh/mitoshi/releases/latest';

// The helper keeps this much of the system journal (`journalctl --vacuum-time=2weeks`).
export const KEEP_LOGS_SECONDS = 14 * 24 * 60 * 60;

export const NOT_INSTALLED = 'the Mitoshi helper is not installed';
const PARTLY_INSTALLED = 'the Mitoshi helper is only partly installed: install it again';

/**
 * The earlier versions snap keeps to go back to: those `snap list --all` marks
 * disabled, of snaps that also have a version in use. `snap disable` marks a
 * snap's current version the same way, and removing that could remove the snap.
 * Names and revisions are only taken as snap prints them.
 *
 * @param {string} listing the output of `snap list --all`
 * @returns {Array<{name: string, revision: string}>}
 */
export function disabledSnaps(listing) {
    const versions = listing.split('\n').slice(1)
        .map(line => line.trim().split(/\s+/))
        // Name, Version, Rev, Tracking, Publisher, Notes.
        .filter(columns => columns.length >= 6)
        .map(columns => ({
            name: columns[0],
            revision: columns[2],
            disabled: columns.at(-1).split(',').includes('disabled'),
        }));
    const inUse = new Set(versions.filter(({disabled}) => !disabled).map(({name}) => name));
    return versions
        .filter(({name, disabled}) => disabled && inUse.has(name))
        .map(({name, revision}) => ({name, revision}))
        .filter(({name, revision}) => /^[a-z0-9][a-z0-9_-]*$/.test(name) && /^x?[0-9]+$/.test(revision));
}

/** Whether a journal file is archived: journald no longer writes to it. */
export const isArchivedJournal = name => /@.*\.journal~?$/.test(name);

/**
 * Why the helper cannot be used, or null. A helper anyone but root could change
 * would run their code as root, so it is never run.
 *
 * @param {object} installed
 * @param {{type: string, uid: number, mode: number}|null} installed.helper the
 *     helper file, not followed if a link, or null if there is none
 * @param {boolean} installed.policy whether its permission file is there
 * @param {boolean} installed.pkexec whether pkexec is installed
 */
export function helperProblem({helper, policy, pkexec}) {
    if (helper === null)
        return NOT_INSTALLED;
    if (helper.type !== 'file' || helper.uid !== 0 || (helper.mode & 0o022) !== 0 || (helper.mode & 0o100) === 0)
        return 'the Mitoshi helper is not safe to run: it must be a program only root can change';
    if (!policy || !pkexec)
        return PARTLY_INSTALLED;
    return null;
}

/** Whether installing the helper is what the user has to do. */
export const needsSetup = problem => problem === NOT_INSTALLED || problem === PARTLY_INSTALLED;

// How pkexec ends when the helper did not run.
const REFUSED = {
    126: 'the password was not given',
    127: 'pkexec did not let the Mitoshi helper run',
};

/**
 * What the helper did for each action, from how pkexec ended and what the
 * helper printed. An action without a line was not done.
 *
 * @param {string[]} actions
 * @param {{status: number, stdout: string, stderr: string}} result
 * @returns {Map<string, {done: boolean, reason?: string}>}
 */
export function helperResults(actions, {status, stdout, stderr}) {
    const results = new Map();
    const refused = REFUSED[status];
    if (!refused) {
        for (const line of stdout.split('\n')) {
            let value;
            try {
                value = JSON.parse(line);
            } catch {
                continue;
            }
            if (!actions.includes(value?.action) || typeof value.done !== 'boolean' || results.has(value.action))
                continue;
            results.set(value.action, value.done ? {done: true}
                : {done: false, reason: typeof value.reason === 'string' ? value.reason : 'the helper could not do it'});
        }
    }
    const missing = refused ?? (stderr.trim() || 'the Mitoshi helper stopped before it was done');
    for (const action of actions.filter(action => !results.has(action)))
        results.set(action, {done: false, reason: missing});
    return results;
}

/** Names as a list a person reads: "a", "a and b", "a, b and c". */
export function listed(names) {
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
