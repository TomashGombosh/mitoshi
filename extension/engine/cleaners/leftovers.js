import GLib from 'gi://GLib';

import * as folders from '../adapters/folders.js';
import * as git from '../adapters/git.js';
import {findingId} from '../adapters/identity.js';
import {sizeBytes} from '../adapters/size.js';
import {createFinding, Kind} from '../domain/finding.js';
import {LEFTOVER_NAMES, leftoverBlockers, restoreHint} from '../domain/leftover.js';
import {isWithin} from '../domain/paths.js';

// A project with a file changed in this time is being worked on.
const RECENT_SECONDS = 24 * 60 * 60;

/** The finding for a folder, or null when it is not a disposable leftover. */
function inspect(path, {config, now, activity}) {
    if (!folders.isFolder(path) || !isWithin(path, config.projectFolders) ||
        // Neither inside an ignored folder, nor holding one.
        isWithin(path, config.ignore) || config.ignore.some(kept => isWithin(kept, [path])))
        return null;

    const parent = GLib.path_get_dirname(path);
    const name = GLib.path_get_basename(path);
    const restore = restoreHint(name, GLib.path_get_basename(parent), folders.namesIn(parent));
    const checkout = restore && git.checkoutRoot(parent);
    // Git gives the real top folder, so a path through a link does not lie in it.
    if (!checkout || !isWithin(parent, [checkout]) || !git.isDisposable(parent, name))
        return null;

    const size = sizeBytes(path);
    const containsCheckout = folders.containsGitEntry(path);
    // Anything going on in the checkout counts, not only inside this folder.
    const {recentlyChanged, inUse} = activity(checkout, now());

    return createFinding({
        id: findingId('leftover', path),
        label: `${GLib.path_get_basename(checkout)}: ${path.slice(checkout.length + 1)}`,
        kind: Kind.REBUILDABLE,
        sizeBytes: size,
        effect: restore === 'build the project again' ? 'Build the project again to get it back.'
            : `Run ${restore} in ${GLib.path_get_basename(checkout)} to get it back.`,
        blockers: leftoverBlockers({containsCheckout, recentlyChanged, inUse}),
        details: {path, checkout, restore},
    });
}

/**
 * Finds and removes dependency, build and provider folders that can be made
 * again, inside the user's project folders.
 *
 * @param {object} dependencies
 * @param {() => {projectFolders: string[], ignore: string[]}} dependencies.loadConfig
 * @param {() => string[]} dependencies.processPaths
 * @param {() => number} dependencies.now epoch seconds
 */
export function leftoverCleaner({loadConfig, processPaths, now}) {
    const located = new Map();

    const activity = (checkout, time, running = processPaths()) => ({
        recentlyChanged: folders.changedSince(checkout, time - RECENT_SECONDS),
        inUse: running.some(path => isWithin(path, [checkout])),
    });

    return {
        name: 'leftovers',
        prefix: 'leftover',
        scan() {
            const config = loadConfig();
            const findings = [];
            const errors = [];
            if (config.projectFolders.length === 0)
                errors.push('No project folders are chosen yet');

            // One look at the running processes, and one answer per checkout, is
            // enough for a scan; removal asks again.
            const running = processPaths();
            const seen = new Map();
            const context = {
                config,
                now,
                activity: (checkout, time) => {
                    if (!seen.has(checkout))
                        seen.set(checkout, activity(checkout, time, running));
                    return seen.get(checkout);
                },
            };
            located.clear();
            const visited = new Set();

            for (const root of config.projectFolders) {
                const {folders: paths, error} = folders.findFolders(root, LEFTOVER_NAMES);
                if (error)
                    errors.push(error);
                for (const path of paths) {
                    // Chosen folders may lie inside one another.
                    if (visited.has(path))
                        continue;
                    visited.add(path);
                    try {
                        const finding = inspect(path, context);
                        if (finding) {
                            located.set(finding.id, path);
                            findings.push(finding);
                        }
                    } catch (problem) {
                        errors.push(`${path}: ${problem.message}`);
                    }
                }
            }
            return {findings, errors};
        },
        remove(finding) {
            const skip = reason => ({removed: false, reason});
            const path = located.get(finding.id);
            if (!path)
                return skip('not found by the last scan');
            if (!folders.isFolder(path))
                return skip('already removed');

            const current = inspect(path, {config: loadConfig(), now, activity});
            if (!current)
                return skip('no longer a folder that can be made again');
            if (current.blockers.length > 0)
                return skip(current.blockers.join(', '));

            folders.removeFolder(path);
            return {removed: true, freedBytes: current.sizeBytes};
        },
    };
}
