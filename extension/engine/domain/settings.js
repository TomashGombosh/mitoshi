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

// The wolf's position is a share, from 0 to 1, of the space he leaves free across and
// down the work area. So it still fits after the dock, the resolution or the display
// changes. The corners are its extremes and have names.
const CORNERS = {
    'bottom-right': {x: 1, y: 1},
    'bottom-left': {x: 0, y: 1},
    'top-right': {x: 1, y: 0},
    'top-left': {x: 0, y: 0},
};

/** The corners of the main display the wolf can sit in. The first is where he starts. */
export const WOLF_POSITIONS = Object.freeze(Object.keys(CORNERS));

/**
 * Where a wolf `size` wide and high stands, kept inside the work area.
 *
 * @param {string|{x: number, y: number}} position a corner's name, or shares of the free space
 */
export function wolfPlace(position, area, size) {
    const {x, y} = CORNERS[position] ?? position;
    return {
        x: area.x + Math.round(x * Math.max(0, area.width - size)),
        y: area.y + Math.round(y * Math.max(0, area.height - size)),
    };
}

/**
 * The position that brings the wolf's top left as close to `point` as the work area
 * allows. Four decimals are enough to give the same pixel back on any display with
 * less than 10,000 free pixels.
 *
 * @returns {string|{x: number, y: number}}
 */
export function wolfPositionAt(point, area, size) {
    const share = (offset, free) => free > 0
        ? Math.round(Math.min(1, Math.max(0, offset / free)) * 10000) / 10000 : 0;
    const x = share(point.x - area.x, area.width - size);
    const y = share(point.y - area.y, area.height - size);
    return WOLF_POSITIONS.find(name => CORNERS[name].x === x && CORNERS[name].y === y) ?? {x, y};
}
