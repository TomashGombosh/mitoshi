import {existsSync} from 'node:fs';

import {entriesIn, join} from './walk.js';

const MAX_DEPTH = 4;

/**
 * Folders under `root` that hold a Git checkout. Hidden folders, dependencies
 * and symbolic links are not entered, and the search stops at each checkout.
 * A folder that cannot be read is an error unless `skipUnreadable` is set.
 */
export function findRepositories(root, {skipUnreadable = false} = {}, depth = 0) {
    if (existsSync(join(root, '.git')))
        return [root];
    if (depth >= MAX_DEPTH)
        return [];

    const found = [];
    try {
        for (const {name, isFolder} of entriesIn(root)) {
            if (!isFolder)
                continue;
            if (typeof name !== 'string')
                throw new Error(`${root} holds a folder whose name cannot be read: ${name}`);
            if (!name.startsWith('.') && name !== 'node_modules')
                found.push(...findRepositories(join(root, name), {skipUnreadable}, depth + 1));
        }
    } catch (error) {
        if (!skipUnreadable)
            throw error;
    }
    return found;
}
