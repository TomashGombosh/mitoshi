/**
 * Asks the adapters of an engine about the same folder. GJS and Node.js both run
 * this, so it uses nothing of either.
 */
export function probe({folders, size, git, repositories, identity}, root) {
    const answer = action => {
        try {
            return action();
        } catch {
            // The words differ, that it failed must not.
            return 'an error';
        }
    };
    const sorted = values => [...values].sort();
    const paths = [
        '', 'app', 'app/', 'app/file', 'linked', 'linked/inner', 'linked/new/deep', 'dangling', 'dangling/deep',
        'up/deep', 'gone', 'gone/deep', 'closed', 'closed/inner', 'app/file/deep', 'app/../linked/x',
    ].map(path => `${root}/${path}`);
    const each = (ask, asked = paths) => Object.fromEntries(asked.map(path => [path, answer(() => ask(path))]));
    // GIO takes what it may not look at for something missing. Node.js does not: folders.test.js.
    const visible = paths.filter(path => !path.endsWith('/closed/inner'));

    return {
        exists: each(folders.exists, visible),
        isFile: each(folders.isFile),
        isFolder: each(folders.isFolder),
        isPlainFolder: ['app', 'app/inner', 'linked/inner', 'gone'].map(path => folders.isPlainFolder(root, path)),
        realPath: each(folders.realPath),
        modifiedTime: each(folders.modifiedTime, visible),
        namesIn: each(path => sorted(folders.namesIn(path))),
        // Not of the whole: there, a `.git` or the closed folder comes first, as the disk lists them.
        containsGitEntry: each(folders.containsGitEntry, paths.slice(1)),
        containsCheckout: each(git.containsCheckout),
        changedSince: [999999999, 1000000000, 1000000000.9, 1000000001].map(since =>
            answer(() => folders.changedSince(`${root}/dated`, since))),
        findFolders: ['', '/app', '/linked', '/closed', '/gone', '/app/build'].map(path => {
            const {folders: found, error} = folders.findFolders(`${root}${path}`, ['node_modules', 'build']);
            return [sorted(found), error !== null];
        }),
        findRepositories: [{}, {skipUnreadable: true}].map(options =>
            answer(() => sorted(repositories.findRepositories(root, options)))),
        sizeBytes: each(size.sizeBytes),
        readableBytes: each(size.readableBytes),
        folderSizes: [0, 1, 3].map(depth => {
            const {folders: found, unreadable} = size.folderSizes(root, depth);
            return [sorted(found.map(({path, sizeBytes}) => `${path} ${sizeBytes}`)), unreadable.length];
        }),
        findingId: identity.findingId('cache', root, 1.5, null, ['ž', '\u2028', '"'], {a: undefined, b: 1}),
    };
}
