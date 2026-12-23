// The engine whose scenarios are run: extension/engine with GJS, desktop/engine with
// Node.js. The scenarios in tests/engine/ take everything of it from here.
import {fileFrom, onNode} from './platform.js';

const folder = onNode ? '../desktop/engine' : '../extension/engine';
const load = file => import(`${folder}/${file}.js`);

export const {
    cacheCleaner, emulatorCleaner, imageCleaner, largeFolderCleaner, leftoverCleaner,
    systemCleaner, trashCleaner, volumeCleaner, worktreeCleaner,
} = await load('cleaners');
export const {removePaths} = await load('adapters/folders');
export const {removeWorktree} = await load('adapters/git');
export const {pullRequests} = await load('adapters/github');
export const {inParallel, scanEach} = await load('adapters/parallel');
export const {podmanTool} = await load('adapters/podman');
export const {output, run, runAll} = await load('adapters/run');
// These differ from system to system, and so does where Node.js keeps them.
export const {openPaths, processCommands, processPaths} = await load(onNode ? 'systems/linux' : 'adapters/processes');
export const {systemTool} = await load(onNode ? 'systems/linux' : 'adapters/system');

const main = fileFrom(import.meta.url, `${folder}/main.js`);

/** How the engine is started from the command line, and how its help names that. */
export const engineCommand = onNode ? [globalThis.process.execPath, main] : ['gjs', '-m', main];
export const engineUsage = `Usage: ${onNode ? 'node' : 'gjs -m'} main.js ` +
    'scan [kind | --each] | clean [--each] <id>... | suggest | programs';

/** A program that runs a line of JavaScript, and the name it is listed under. */
export const script = onNode ? {name: 'node', argv: code => [globalThis.process.execPath, '-e', code]}
    : {name: 'gjs', argv: code => ['gjs', '-c', code]};
