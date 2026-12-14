// The npm commands that write to its cache.
const NPM_WRITERS = new Set(['ci', 'cit', 'i', 'install', 'install-test', 'install-ci-test', 'it',
    'add', 'update', 'up', 'upgrade', 'dedupe', 'audit', 'pack', 'publish', 'cache']);

/**
 * Whether a process is an npm command filling its cache. A server started with
 * `npm exec` runs for hours without doing so, and does not count.
 *
 * @param {string[]} argv
 */
export function isNpmWriting(argv) {
    // npm renames its process to a single "npm ci" string. Other arguments are
    // taken whole: a shell whose script mentions "npm install" is not npm, and
    // the npm it starts is counted on its own.
    const [title = '', ...rest] = argv;
    const words = [...title.split(' '), ...rest];
    const npm = words.findIndex(word => /(^|\/)npm(-cli\.js)?$/.test(word));
    if (npm === -1)
        return false;
    const command = words.slice(npm + 1).find(word => !word.startsWith('-'));
    return NPM_WRITERS.has(command);
}
