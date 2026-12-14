import * as folders from '../adapters/folders.js';
import {findingId} from '../adapters/identity.js';
import {sizeBytes} from '../adapters/size.js';
import {isNpmWriting} from '../domain/commands.js';
import {createFinding, Kind} from '../domain/finding.js';
import {isWithin} from '../domain/paths.js';

// `folder` is relative to the home folder. A process anywhere in `usedIn` means
// the cache is in use.
const CACHES = [
    {
        label: 'Gradle cache',
        folder: '.gradle/caches',
        usedIn: '.gradle',
        restore: 'Gradle downloads it again on the next build',
        effect: 'Gradle downloads it again on the next build.',
    },
    {
        label: 'Gradle distributions',
        folder: '.gradle/wrapper/dists',
        usedIn: '.gradle',
        restore: 'the Gradle wrapper downloads its version again',
        effect: 'The Gradle wrapper downloads its version again on the next build.',
    },
    {
        label: 'npm cache',
        folder: '.npm/_cacache',
        usedIn: '.npm/_cacache',
        busy: isNpmWriting,
        restore: 'npm downloads packages again',
        effect: 'npm downloads packages again when it needs them.',
    },
];

/**
 * Download caches in their usual places in the home folder.
 *
 * @param {object} dependencies
 * @param {string} dependencies.home
 * @param {() => {ignore: string[]}} dependencies.loadConfig
 * @param {() => string[]} dependencies.usedPaths
 * @param {() => string[][]} dependencies.processCommands
 */
export function cacheCleaner({home, loadConfig, usedPaths, processCommands}) {
    const located = new Map();

    function inspect(cache) {
        const path = `${home}/${cache.folder}`;
        const {ignore} = loadConfig();
        if (!folders.isPlainFolder(home, cache.folder) ||
            ignore.some(kept => isWithin(path, [kept]) || isWithin(kept, [path])))
            return null;

        const size = sizeBytes(path);
        const inUse = usedPaths().some(used => isWithin(used, [`${home}/${cache.usedIn}`])) ||
            Boolean(cache.busy && processCommands().some(cache.busy));

        return createFinding({
            id: findingId('cache', path),
            label: cache.label,
            kind: Kind.REBUILDABLE,
            sizeBytes: size,
            effect: cache.effect,
            blockers: inUse ? ['in use'] : [],
            details: {path, restore: cache.restore},
        });
    }

    return {
        name: 'caches',
        prefix: 'cache',
        scan() {
            const findings = [];
            const errors = [];
            located.clear();
            for (const cache of CACHES) {
                try {
                    const finding = inspect(cache);
                    if (finding) {
                        located.set(finding.id, cache);
                        findings.push(finding);
                    }
                } catch (error) {
                    errors.push(`${cache.label}: ${error.message}`);
                }
            }
            return {findings, errors};
        },
        remove(finding) {
            const skip = reason => ({removed: false, reason});
            const cache = located.get(finding.id);
            const current = cache && inspect(cache);
            if (!current)
                return skip('no longer there to clean');
            if (current.blockers.length > 0)
                return skip(current.blockers.join(', '));

            folders.removeFolder(current.details.path);
            return {removed: true, freedBytes: current.sizeBytes};
        },
    };
}
