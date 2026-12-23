import process from 'node:process';

import * as linux from './systems/linux.js';

// What differs from system to system: where things live, which programs use a
// folder, the program readings, the Trash and the system's own files.
const SYSTEMS = {linux};

/**
 * The operations of the system this runs on. One without them is refused as a
 * whole: what cannot be checked must never be offered.
 */
export function systemFor(platform = process.platform) {
    if (!Object.hasOwn(SYSTEMS, platform))
        throw new Error(`Mitoshi cannot check a computer with ${platform} yet`);
    return SYSTEMS[platform];
}
