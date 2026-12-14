import {isWithin} from './paths.js';

/** `~` and `~/...` stand for the home folder. */
export function expandHome(path, home) {
    return path === '~' || path.startsWith('~/') ? `${home}${path.slice(1)}` : path;
}

export function shortenHome(path, home) {
    return isWithin(path, [home]) ? `~${path.slice(home.length)}` : path;
}

/**
 * Why a folder cannot be a project folder, or null. The home folder and the
 * whole disk would bring every tool's own checkouts into cleaning.
 */
export function folderProblem(path, home) {
    return isWithin(home, [path]) ? 'Choose a folder inside your home folder, not all of it' : null;
}

export const addFolder = (folders, path) => [...new Set([...folders, path])].sort();

export const removeFolder = (folders, path) => folders.filter(folder => folder !== path);
