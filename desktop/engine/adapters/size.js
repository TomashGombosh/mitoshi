import {lstatSync} from 'node:fs';

import {entriesIn, join} from './walk.js';

// `blocks` counts parts of 512 bytes, whatever the disk uses.
const usedBy = info => Number(info.blocks) * 512;

/** Disk space the folder uses, without following other file systems. */
export function sizeBytes(path) {
    const {folders: [measured], unreadable} = folderSizes(path, 0);
    if (unreadable.length > 0)
        throw new Error(`Its size could not be measured: ${unreadable[0]}`);
    return measured.sizeBytes;
}

/** Like sizeBytes, but counts what it can when parts cannot be read. */
export function readableBytes(path) {
    return folderSizes(path, 0).folders[0]?.sizeBytes ?? 0;
}

/**
 * The sizes of `root` and of the folders under it, `depth` levels down.
 * `unreadable` holds a line for each part that could not be read, with its path.
 *
 * A file with several names is counted once, links count for themselves, and
 * nothing on another device is counted.
 */
export function folderSizes(root, depth) {
    const folders = [];
    const unreadable = [];
    const counted = new Set();
    let device = null;

    const attempt = (path, action) => {
        try {
            return action();
        } catch (error) {
            unreadable.push(`${path}: ${error.message}`);
            return null;
        }
    };
    const measure = (path, level) => {
        // Whole numbers of any size: Windows numbers files beyond what a double holds.
        const info = attempt(path, () => lstatSync(path, {bigint: true}));
        if (info === null)
            return 0;
        device ??= info.dev;
        if (info.dev !== device)
            return 0;
        let total = usedBy(info);
        if (info.isDirectory()) {
            for (const {name} of attempt(path, () => entriesIn(path)) ?? [])
                total += measure(join(path, name), level + 1);
        } else if (info.nlink > 1n) {
            if (counted.has(info.ino))
                return 0;
            counted.add(info.ino);
        }
        if (level === 0 || info.isDirectory() && level <= depth)
            folders.push({sizeBytes: total, path: String(path)});
        return total;
    };
    measure(root, 0);
    return {folders, unreadable};
}
