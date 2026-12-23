import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {resolve} from 'node:path';

// Runs `use` with other functions in place of those of node:fs, for the adapters too.
function withFs(functions, use) {
    const originals = Object.fromEntries(Object.keys(functions).map(name => [name, fs[name]]));
    Object.assign(fs, functions);
    syncBuiltinESMExports();
    try {
        return use();
    } finally {
        Object.assign(fs, originals);
        syncBuiltinESMExports();
    }
}

/**
 * Runs `use` while everything in `folder` says it is on another disk, as
 * something mounted there would. linux/mount.test.js does it with a real one.
 */
export function onAnotherDevice(folder, use) {
    const {lstatSync} = fs;
    const moved = resolve(folder);
    return withFs({
        lstatSync(path, options) {
            const info = lstatSync(path, options);
            if (resolve(String(path)).startsWith(moved))
                info.dev += options?.bigint ? 1n : 1;
            return info;
        },
    }, use);
}

/**
 * Runs `use` while nothing can be removed or searched, and returns what was
 * tried. A path that must be refused, such as `/`, is only ever tested in here:
 * without the refusal under test, the real functions would remove it.
 *
 * @returns {string[]}
 */
export function triedToRemove(use) {
    const tried = [];
    const refuse = name => path => {
        tried.push(`${name} ${path}`);
        throw new Error('Not in a test');
    };
    withFs(Object.fromEntries(['readdirSync', 'rmdirSync', 'rmSync', 'unlinkSync'].map(name => [name, refuse(name)])), use);
    return tried;
}
