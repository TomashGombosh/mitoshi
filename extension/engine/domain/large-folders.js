import {isWithin} from './paths.js';

/**
 * The folders worth showing: big ones one or two levels down. A folder is left
 * out when a big folder inside it already says where the space goes.
 *
 * @param {Array<{path: string, sizeBytes: number}>} folders sizes under `root`
 * @param {string} root
 * @param {number} thresholdBytes
 */
export function largeFolders(folders, root, thresholdBytes) {
    const big = folders.filter(folder => folder.path !== root && folder.sizeBytes >= thresholdBytes);
    return big
        .filter(folder => !big.some(other => other.path.startsWith(`${folder.path}/`)))
        .sort((a, b) => b.sizeBytes - a.sizeBytes);
}

/** The outermost of the paths, so that nothing is taken off twice. */
export function outermost(paths) {
    const unique = [...new Set(paths)];
    return unique.filter(path => !unique.some(other => other !== path && isWithin(path, [other])));
}

/**
 * Folder sizes as if the excluded folders were not there.
 *
 * @param {Array<{path: string, sizeBytes: number}>} folders
 * @param {Array<{path: string, sizeBytes: number}>} excluded none inside another
 */
export function withoutFolders(folders, excluded) {
    const paths = excluded.map(one => one.path);
    return folders.filter(folder => !isWithin(folder.path, paths)).map(folder => ({
        path: folder.path,
        sizeBytes: excluded.filter(one => isWithin(one.path, [folder.path]))
            .reduce((size, one) => size - one.sizeBytes, folder.sizeBytes),
    }));
}

/** The folders at most `levels` below `root`, and `root` itself. */
export function withinLevels(folders, root, levels) {
    return folders.filter(({path}) => path === root || path.slice(root.length + 1).split('/').length <= levels);
}
