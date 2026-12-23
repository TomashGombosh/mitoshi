import {Buffer, isUtf8} from 'node:buffer';
import {lstatSync, readdirSync} from 'node:fs';

/**
 * The path of something in a folder. Always written with `/`, which every system
 * accepts and the rules expect.
 */
export function join(folder, name) {
    if (typeof folder === 'string' && typeof name === 'string')
        return folder.endsWith('/') ? `${folder}${name}` : `${folder}/${name}`;
    return Buffer.concat([Buffer.from(folder), Buffer.from('/'), Buffer.from(name)]);
}

/**
 * What a folder holds. Linux allows names that are not text: those stay bytes,
 * because as text they would name nothing.
 *
 * @param {string|Buffer} folder
 * @returns {Array<{name: string|Buffer, isFolder: boolean}>} a link to a folder is not a folder
 */
export function entriesIn(folder) {
    let entries = readdirSync(folder, {withFileTypes: true});
    // What could not be read as text got this character.
    if (entries.some(({name}) => name.includes('\uFFFD')))
        entries = readdirSync(folder, {withFileTypes: true, encoding: 'buffer'});
    return entries.map(entry => ({
        name: typeof entry.name !== 'string' && isUtf8(entry.name) ? entry.name.toString() : entry.name,
        isFolder: entry.isDirectory(),
    }));
}

/**
 * Everything under `root`, but not `root` itself. Links are listed and never
 * followed, `root` included.
 *
 * @param {string} root
 * @param {object} [options]
 * @param {(entry: {path: string|Buffer, name: string|Buffer, isFolder: boolean}) => boolean} [options.enter]
 *     whether to look inside a folder
 * @param {(error: Error) => void} [options.unreadable] told about each folder that
 *     cannot be read; without it, the first one ends the walk with an error
 */
export function* walk(root, {enter = () => true, unreadable} = {}) {
    const attempt = action => {
        try {
            return action();
        } catch (error) {
            if (!unreadable)
                throw error;
            unreadable(error);
            return null;
        }
    };

    const folders = attempt(() => lstatSync(root).isDirectory()) ? [root] : [];
    while (folders.length > 0) {
        const folder = folders.pop();
        for (const {name, isFolder} of attempt(() => entriesIn(folder)) ?? []) {
            const entry = {path: join(folder, name), name, isFolder};
            if (isFolder && enter(entry))
                folders.push(entry.path);
            yield entry;
        }
    }
}
