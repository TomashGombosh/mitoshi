/**
 * Whether Node.js runs the tests, against the engine in desktop/. Otherwise GJS
 * does, against the one in extension/.
 */
export const onNode = Boolean(globalThis.process?.versions?.node);

export const {
    exists, fileFrom, link, makeFolder, ownId, ownUser, processors, read, removeAll, seconds,
    setVariable, sleep, startProgram, temporaryFolder, variable, write,
} = await import(onNode ? './platform/node.js' : './platform/gjs.js');
