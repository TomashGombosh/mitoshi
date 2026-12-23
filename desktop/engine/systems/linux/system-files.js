import {lstatSync, readdirSync} from 'node:fs';

import {disabledSnaps, HELPER_PATH, HELPER_POLICY, isArchivedJournal}
    from '../../../../extension/engine/domain/system.js';
import {findProgram, run} from '../../adapters/run.js';
import {join} from '../../adapters/walk.js';

function infoOf(path) {
    try {
        return lstatSync(path);
    } catch {
        return null;
    }
}

function typeOf(info) {
    if (info.isFile())
        return 'file';
    if (info.isDirectory())
        return 'folder';
    return info.isSymbolicLink() ? 'link' : 'other';
}

const usedBy = info => (info?.blocks ?? 0) * 512;

// The entries of a folder, or none if it is missing or closed to this user.
function entriesOf(folder) {
    let names;
    try {
        names = readdirSync(folder);
    } catch {
        return [];
    }
    return names.map(name => ({name, info: infoOf(join(folder, name))})).filter(({info}) => info !== null)
        .map(({name, info}) => ({
            name,
            type: typeOf(info),
            sizeBytes: usedBy(info),
            modified: Math.floor(info.mtimeMs / 1000),
        }));
}

/**
 * What a user without administrator rights can see of the system files the
 * helper removes: sizes come from listing folders, never from reading files.
 * Only the helper, run through pkexec, removes anything.
 *
 * @param {object} [options] for tests
 * @param {string} [options.root] the folder that stands for `/` in what is listed. It
 *     never moves the helper: what runs as root is not for a caller to choose.
 * @param {string} [options.helper]
 * @param {string} [options.policy] the helper's permission file
 * @param {(argv: string[]) => {status: number, stdout: string, stderr: string}} [options.run]
 */
export function systemTool({root = '/', helper = HELPER_PATH, policy = HELPER_POLICY, run: start = run} = {}) {
    const [snaps, journal, packages] = ['var/lib/snapd/snaps', 'var/log/journal', 'var/cache/apt/archives']
        .map(path => join(root, path));
    return {
        /** Disabled snap versions and their sizes, or null where snap is not installed. */
        oldSnaps() {
            if (findProgram('snap') === null)
                return null;
            const result = start(['snap', 'list', '--all']);
            if (result.status !== 0)
                throw new Error(`snap could not list the installed versions: ${result.stderr.trim()}`);
            return disabledSnaps(result.stdout).map(version => ({
                ...version,
                sizeBytes: usedBy(infoOf(`${snaps}/${version.name}_${version.revision}.snap`)),
            }));
        },

        /** Archived journal files, in each machine's folder. */
        archivedJournals() {
            return entriesOf(journal).filter(entry => entry.type === 'folder').flatMap(machine =>
                entriesOf(`${journal}/${machine.name}`)
                    .filter(entry => entry.type === 'file' && isArchivedJournal(entry.name))
                    .map(entry => ({...entry, name: `${machine.name}/${entry.name}`})));
        },

        /** Package files apt downloaded. */
        packageFiles() {
            return entriesOf(packages).filter(entry => entry.type === 'file' && entry.name.endsWith('.deb'));
        },

        /** What is installed of the helper, for `helperProblem`. */
        installed() {
            const info = infoOf(helper);
            return {
                helper: info && {type: typeOf(info), uid: info.uid, mode: info.mode},
                policy: infoOf(policy) !== null,
                pkexec: findProgram('pkexec') !== null,
            };
        },

        /**
         * Runs the helper through pkexec, which asks for an administrator's
         * password, and waits until it is done.
         *
         * @param {string[]} actions
         */
        runHelper(actions) {
            return start(['pkexec', helper, ...actions]);
        },
    };
}
