import GLib from 'gi://GLib';

import * as folders from './adapters/folders.js';
import * as git from './adapters/git.js';
import {findingId} from './adapters/identity.js';
import {findRepositories} from './adapters/repositories.js';
import {folderSizes, readableBytes, sizeBytes} from './adapters/size.js';
import {cacheCleaner as createCacheCleaner} from './cleaners/caches.js';
import {emulatorCleaner as createEmulatorCleaner} from './cleaners/emulators.js';
import {imageCleaner as createImageCleaner} from './cleaners/images.js';
import {largeFolderCleaner as createLargeFolderCleaner} from './cleaners/large-folders.js';
import {leftoverCleaner as createLeftoverCleaner} from './cleaners/leftovers.js';
import {systemCleaner as createSystemCleaner} from './cleaners/system.js';
import {trashCleaner as createTrashCleaner} from './cleaners/trash.js';
import {volumeCleaner as createVolumeCleaner} from './cleaners/volumes.js';
import {worktreeCleaner as createWorktreeCleaner} from './cleaners/worktrees.js';

// Bind platform operations here so cleaner decisions can run with in-memory inputs.
const basename = path => GLib.path_get_basename(path);
const dirname = path => GLib.path_get_dirname(path);
const isDirectory = path => GLib.file_test(path, GLib.FileTest.IS_DIR);
const now = () => GLib.DateTime.new_now_utc().to_unix();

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
