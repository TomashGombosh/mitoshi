/** Whether `path` is one of `folders` or lies inside one. Both are absolute. */
export function isWithin(path, folders) {
    return folders.some(folder => {
        const base = folder.endsWith('/') ? folder : `${folder}/`;
        return path === folder || path.startsWith(base);
    });
}

/** Whether to leave `path` alone: it lies in a folder on the ignore list, or holds one. */
export const leftAlone = (path, ignore) =>
    isWithin(path, ignore) || ignore.some(kept => isWithin(kept, [path]));
