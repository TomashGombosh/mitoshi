import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {disabledSnaps, HELPER_PATH, HELPER_POLICY, isArchivedJournal} from '../domain/system.js';
import {run} from './run.js';

const ATTRIBUTES = 'standard::name,standard::type,standard::allocated-size,unix::uid,unix::mode,time::modified';
const TYPES = {[Gio.FileType.REGULAR]: 'file', [Gio.FileType.DIRECTORY]: 'folder', [Gio.FileType.SYMBOLIC_LINK]: 'link'};

function infoOf(path) {
    try {
        return Gio.File.new_for_path(path).query_info(ATTRIBUTES, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    } catch {
        return null;
    }
}

const entryOf = info => ({
    name: info.get_name(),
    type: TYPES[info.get_file_type()] ?? 'other',
    sizeBytes: Number(info.get_attribute_uint64('standard::allocated-size')),
    modified: Number(info.get_attribute_uint64('time::modified')),
});

// The entries of a folder, or none if it is missing or closed to this user.
function entriesIn(folder) {
    let enumerator;
    try {
        enumerator = Gio.File.new_for_path(folder)
            .enumerate_children(ATTRIBUTES, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    } catch {
        return [];
    }
    const entries = [];
    let info;
    while ((info = enumerator.next_file(null)) !== null)
        entries.push(entryOf(info));
    return entries;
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
    const [snaps, journal, packages] = ['/var/lib/snapd/snaps', '/var/log/journal', '/var/cache/apt/archives']
        .map(path => GLib.build_filenamev([root, path]));
    return {
        /** Disabled snap versions and their sizes, or null where snap is not installed. */
        oldSnaps() {
            if (GLib.find_program_in_path('snap') === null)
                return null;
            const result = start(['snap', 'list', '--all']);
            if (result.status !== 0)
                throw new Error(`snap could not list the installed versions: ${result.stderr.trim()}`);
            return disabledSnaps(result.stdout).map(version => ({
                ...version,
                sizeBytes: Number(infoOf(`${snaps}/${version.name}_${version.revision}.snap`)
                    ?.get_attribute_uint64('standard::allocated-size') ?? 0),
            }));
        },

        /** Archived journal files, in each machine's folder. */
        archivedJournals() {
            return entriesIn(journal).filter(entry => entry.type === 'folder').flatMap(machine =>
                entriesIn(`${journal}/${machine.name}`)
                    .filter(entry => entry.type === 'file' && isArchivedJournal(entry.name))
                    .map(entry => ({...entry, name: `${machine.name}/${entry.name}`})));
        },

        /** Package files apt downloaded. */
        packageFiles() {
            return entriesIn(packages).filter(entry => entry.type === 'file' && entry.name.endsWith('.deb'));
        },

        /** What is installed of the helper, for `helperProblem`. */
        installed() {
            const info = infoOf(helper);
            return {
                helper: info && {
                    type: TYPES[info.get_file_type()] ?? 'other',
                    uid: info.get_attribute_uint32('unix::uid'),
                    mode: info.get_attribute_uint32('unix::mode'),
                },
                policy: infoOf(policy) !== null,
                pkexec: GLib.find_program_in_path('pkexec') !== null,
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
