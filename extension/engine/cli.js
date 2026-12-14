export const USAGE = 'Usage: gjs -m main.js scan';

/** @param {string[]} args arguments after the script name */
export function parseArguments(args) {
    const [command, ...rest] = args;

    if (command === 'scan' && rest.length === 0)
        return {command};

    throw new Error(USAGE);
}
