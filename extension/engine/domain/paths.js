/** Whether `path` is one of `folders` or lies inside one. Both are absolute. */
export function isWithin(path, folders) {
    return folders.some(folder => {
        const base = folder.endsWith('/') ? folder : `${folder}/`;
        return path === folder || path.startsWith(base);
    });
}
