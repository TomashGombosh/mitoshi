import {isWithin} from './paths.js';

const LIMIT = 8;

/**
 * Folders worth choosing as project folders: those that hold Git checkouts. A
 * broad folder such as Documents is never suggested; a checkout that sits
 * directly in one is suggested by itself.
 *
 * @param {string[]} checkouts
 * @param {{home: string, broad: string[]}} folders
 * @returns {Array<{path: string, checkouts: number}>} the fullest first
 */
export function suggestFolders(checkouts, {home, broad}) {
    const tooBroad = new Set([home, ...broad]);
    const counts = new Map();
    for (const checkout of checkouts) {
        if (checkout === home)
            continue;
        const parent = checkout.slice(0, checkout.lastIndexOf('/'));
        const folder = tooBroad.has(parent) ? checkout : parent;
        counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }

    // A folder inside another suggestion adds to it.
    const folders = [...counts.keys()];
    const outermost = folders.filter(path => !folders.some(other => other !== path && isWithin(path, [other])));
    return outermost
        .map(path => ({
            path,
            checkouts: folders.filter(folder => isWithin(folder, [path]))
                .reduce((total, folder) => total + counts.get(folder), 0),
        }))
        .sort((a, b) => b.checkouts - a.checkouts || a.path.localeCompare(b.path))
        .slice(0, LIMIT);
}
