export const USAGE = 'Usage: gjs -m main.js scan | clean <id>... | suggest';

// What a scan prints. A path never matches, so none can be passed in.
const ID = /^[a-z-]+:[0-9a-f]{64}$/;

/** @param {string[]} args arguments after the script name */
export function parseArguments(args) {
    const [command, ...rest] = args;

    if ((command === 'scan' || command === 'suggest') && rest.length === 0)
        return {command};
    if (command === 'clean' && rest.length > 0 && rest.every(id => ID.test(id)))
        return {command, ids: rest};

    throw new Error(USAGE);
}
