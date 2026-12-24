import {
    closeSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';

// Null when there is no such file. Any other failure is for the caller.
function ifThere(look) {
    try {
        return look();
    } catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
}

export const readIfThere = path => ifThere(() => readFileSync(path, 'utf8'));

// Written beside the file and then put in its place, so a failure never leaves half a file.
function replace(path, text, mode) {
    mkdirSync(dirname(path), {recursive: true, mode: 0o700});
    const fresh = `${path}.${randomUUID()}`;
    try {
        const file = openSync(fresh, 'wx', mode);
        try {
            writeFileSync(file, text);
            fsyncSync(file);
        } finally {
            closeSync(file);
        }
        renameSync(fresh, path);
    } catch (error) {
        rmSync(fresh, {force: true});
        throw error;
    }
}

/** Replaces what a file holds. One that is a link, as into someone's dotfiles, is written where it leads. */
export function writeSettingsFile(path, text) {
    const target = ifThere(() => realpathSync(path)) ?? path;
    const info = ifThere(() => statSync(target));
    replace(target, text, info ? info.mode & 0o777 : 0o600);
}

/** Replaces a file that only its owner can read. */
export const writePrivateFile = (path, text) => replace(path, text, 0o600);

export const removeIfThere = path => rmSync(path, {force: true});
