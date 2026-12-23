import {statSync} from 'node:fs';
import {basename, dirname} from 'node:path';

import {cacheCleaner as createCacheCleaner} from '../../extension/engine/cleaners/caches.js';
import {emulatorCleaner as createEmulatorCleaner} from '../../extension/engine/cleaners/emulators.js';
import {imageCleaner as createImageCleaner} from '../../extension/engine/cleaners/images.js';
import {largeFolderCleaner as createLargeFolderCleaner} from '../../extension/engine/cleaners/large-folders.js';
import {leftoverCleaner as createLeftoverCleaner} from '../../extension/engine/cleaners/leftovers.js';
import {systemCleaner as createSystemCleaner} from '../../extension/engine/cleaners/system.js';
import {trashCleaner as createTrashCleaner} from '../../extension/engine/cleaners/trash.js';
import {volumeCleaner as createVolumeCleaner} from '../../extension/engine/cleaners/volumes.js';
import {worktreeCleaner as createWorktreeCleaner} from '../../extension/engine/cleaners/worktrees.js';
import * as folders from './adapters/folders.js';
import * as git from './adapters/git.js';
import {findingId} from './adapters/identity.js';
import {findRepositories} from './adapters/repositories.js';
import {folderSizes, readableBytes, sizeBytes} from './adapters/size.js';

// The same cleaners as in the extension, bound to Node.js as
// extension/engine/cleaners.js binds them to GNOME.
const now = () => Math.floor(Date.now() / 1000);

function isDirectory(path) {
    try {
        return statSync(path).isDirectory();
    } catch {
        return false;
    }
}

export const cacheCleaner = options => createCacheCleaner({
    folders, findingId, sizeBytes, ...options,
});
export const emulatorCleaner = options => createEmulatorCleaner({
    folders, findingId, sizeBytes, dirname, ...options,
});
export const imageCleaner = options => createImageCleaner({
    findingId, ...options,
});
export const largeFolderCleaner = options => createLargeFolderCleaner({
    isFolder: folders.isFolder, findingId, folderSizes, readableBytes, ...options,
});
export const leftoverCleaner = options => createLeftoverCleaner({
    folders, git, findingId, sizeBytes, basename, dirname, ...options,
});
export const systemCleaner = options => createSystemCleaner({
    findingId, ...options,
});
export const trashCleaner = options => createTrashCleaner({
    folders, findingId, readableBytes, ...options,
});
export const volumeCleaner = options => createVolumeCleaner({
    findingId, ...options,
});
export const worktreeCleaner = options => createWorktreeCleaner({
    changedSince: folders.changedSince, realPath: folders.realPath, git, findingId, findRepositories, sizeBytes, basename,
    isDirectory, now, ...options,
});
