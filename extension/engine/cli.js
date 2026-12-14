export const USAGE = 'Usage: gjs -m main.js scan [kind] | clean <id>... | suggest | programs';

// What a scan prints. A path never matches, so none can be passed in.
const ID = /^[a-z-]+:[0-9a-f]{64}$/;

/**
 * @param {string[]} args arguments after the script name
 * @param {string[]} [kinds] the kinds of item a scan can be limited to
 */
export function parseArguments(args, kinds = []) {
    const [command, ...rest] = args;

    if (['scan', 'suggest', 'programs'].includes(command) && rest.length === 0)
        return {command};
    if (command === 'scan' && rest.length === 1 && kinds.includes(rest[0]))
        return {command, kind: rest[0]};
    if (command === 'clean' && rest.length > 0 && rest.every(id => ID.test(id)))
        return {command, ids: rest};

    throw new Error(USAGE);
}
