import {isUtf8} from 'node:buffer';
import {lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmdirSync, unlinkSync} from 'node:fs';
import {basename, dirname, isAbsolute, resolve} from 'node:path';
import process from 'node:process';

import {entriesIn, join, walk} from './walk.js';

/** The path with `/` between its parts. Only on Windows is `\` anything but part of a name. */
export const slashed = process.platform === 'win32' ? path => path.replaceAll('\\', '/') : path => path;

// Facts about the path itself, never about where a link leads. `link/` would be
// followed, so the slash goes.
function infoOf(path, options) {
    try {
        return lstatSync(resolve(path), options);
    } catch {
        return null;
    }
}

/**
 * Folders under `root` with one of the names, and Terraform provider folders.
 * Symbolic links are not followed, and nothing inside a match is searched.
 */
export function findFolders(root, names) {
    const problems = [];
    const ends = ({path}, end) => String(path).endsWith(end);
    const isClosed = entry => entry.name === '.git' || ends(entry, '/.terraform/modules');
    const isMatch = entry => names.includes(entry.name) || ends(entry, '/.terraform/providers');

    const top = {path: root, name: basename(root)};
    if (isClosed(top) || isMatch(top))
        return {folders: isMatch(top) && isFolder(root) ? [root] : [], error: null};

    const folders = [];
    const entries = walk(root, {
        enter: entry => !isClosed(entry) && !isMatch(entry),
        unreadable: error => problems.push(error.message),
    });
    for (const entry of entries) {
        if (!entry.isFolder || isClosed(entry) || !isMatch(entry))
            continue;
        if (typeof entry.path === 'string')
            folders.push(entry.path);
        else
            problems.push(`${entry.path}: its name cannot be read`);
    }
    // What was found still counts.
    return {folders, error: problems.length === 0 ? null : problems.join('\n')};
}

export const isFolder = path => infoOf(path)?.isDirectory() ?? false;

export const isFile = path => infoOf(path)?.isFile() ?? false;

/** Whether something is there, a broken link included. What cannot be looked at counts as there. */
export function exists(path) {
    try {
        lstatSync(resolve(path));
        return true;
    } catch (error) {
        return !['ENOENT', 'ENOTDIR'].includes(error.code);
    }
}

/** The names in a folder. One that is not text is an error: it could not be found again by it. */
export function namesIn(path) {
    return readdirSync(path, {encoding: 'buffer'}).map(name => {
        if (!isUtf8(name))
            throw new Error(`${path} holds a name that cannot be read: ${name}`);
        return name.toString();
    });
}

function linkTarget(path) {
    try {
        return readlinkSync(path);
    } catch {
        return null;
    }
}

// `within` holds the links being followed: they can lead to one another.
function followed(path, within) {
    try {
        // The system's own answer also gives the names as they are on disk.
        return slashed(realpathSync.native(path));
    } catch {
        // Something on the way is missing or cannot be looked at.
    }
    const folder = dirname(path);
    if (folder === path)
        return slashed(path);
    const place = slashed(resolve(followed(folder, within), basename(path)));
    const target = linkTarget(place);
    if (target === null || within.has(place))
        return place;
    // Not `resolve`: `..` after another link goes up from where that link leads.
    return followed(isAbsolute(target) ? target : join(dirname(place), target), new Set([...within, place]));
}

/** The path with every link followed. Parts that do not exist stay as they are. */
export const realPath = path => followed(path, new Set());

/** Whether `base/relative` is a folder reached without any link. */
export function isPlainFolder(base, relative) {
    let path = base;
    return relative.split('/').every(part => {
        path = join(path, part);
        return isFolder(path);
    });
}

export const readText = path => new TextDecoder().decode(readFileSync(path));

/** When it was last written, in microseconds. */
export const modifiedTime = path => Number(lstatSync(path, {bigint: true}).mtimeNs / 1000n);

export function containsGitEntry(path) {
    for (const {name} of walk(path)) {
        if (name === '.git')
            return true;
    }
    return false;
}

/**
 * Whether a file under `root` changed after `since`, in epoch seconds. Folder
 * times are not counted: removing one leftover changes its parent's time.
 */
export function changedSince(root, since) {
    const limit = BigInt(Math.floor(since)) * 1000000000n;
    for (const {path, name, isFolder: isInner} of walk(root, {enter: entry => entry.name !== '.git'})) {
        if (!isInner && name !== '.git' && lstatSync(path, {bigint: true}).mtimeNs > limit)
            return true;
    }
    return false;
}

// `link/`, `..` or a path without its drive would name something else than was
// checked, and a whole disk is never asked for.
const isFullPath = path => isAbsolute(path) && slashed(resolve(path)) === slashed(path) && dirname(path) !== path;

/**
 * Removes a file, a link or a folder with all it holds, and goes on past what
 * cannot be removed. A link is removed and never followed. Anything on another
 * device than `path`, such as a mounted disk, is left alone.
 *
 * @returns {string[]} what could not be removed, and why
 */
function removeTree(path) {
    const problems = [];
    let device = null;
    const remove = at => {
        try {
            const info = lstatSync(at, {bigint: true});
            device ??= info.dev;
            if (info.dev !== device)
                throw new Error(`left alone, as it is on another device: ${at}`);
            if (!info.isDirectory()) {
                unlinkSync(at);
                return;
            }
            const before = problems.length;
            for (const {name} of entriesIn(at))
                remove(join(at, name));
            // With something left inside, the reason is already known.
            if (problems.length === before)
                rmdirSync(at);
        } catch (error) {
            // Gone already is as good as removed.
            if (error.code !== 'ENOENT')
                problems.push(error.message);
        }
    };
    remove(path);
    return problems;
}

export function removeFolder(path) {
    if (!isFullPath(path) || !isFolder(path))
        throw new Error(`Not a folder: ${path}`);
    const [first, ...others] = removeTree(path);
    if (first)
        throw new Error(`Not all of it could be removed: ${first}${others.length > 0 ? ` (and ${others.length} more)` : ''}`);
}

export function removeFile(path) {
    if (!isFullPath(path))
        throw new Error('Only full paths can be removed');
    unlinkSync(path);
}

/**
 * Removes files and whole folders, going on past failures. Links are removed,
 * never followed.
 */
export function removePaths(paths) {
    // All of them first, so that a wrong one means nothing is removed.
    if (!paths.every(isFullPath))
        throw new Error('Only full paths can be removed');
    paths.forEach(removeTree);
}
