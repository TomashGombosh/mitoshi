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

/** The corners of the main display the wolf can sit in. The first is where he starts. */
export const WOLF_POSITIONS = Object.freeze(['bottom-right', 'bottom-left', 'top-right', 'top-left']);

/** Where a wolf `size` wide and high sits, kept inside the work area. */
export function wolfPlace(position, area, size) {
    const [vertical, horizontal] = position.split('-');
    return {
        x: area.x + (horizontal === 'left' ? 0 : Math.max(0, area.width - size)),
        y: area.y + (vertical === 'top' ? 0 : Math.max(0, area.height - size)),
    };
}
