import GLib from 'gi://GLib';
import System from 'system';

import {loadConfig} from './adapters/config.js';
import {realPath} from './adapters/folders.js';
import {pullRequests} from './adapters/github.js';
import {podmanTool} from './adapters/podman.js';
import {pageSize, snapshot} from './adapters/programs.js';
import {inParallel, scanEach} from './adapters/parallel.js';
import {ENGINE_VARIABLE, engineProcess, openPaths, processCommands, processPaths}
    from './adapters/processes.js';
import {findRepositories} from './adapters/repositories.js';
import {systemTool} from './adapters/system.js';
import {clean} from './app/clean.js';
import {scan} from './app/scan.js';
import {cacheCleaner} from './cleaners/caches.js';
import {emulatorCleaner} from './cleaners/emulators.js';
import {imageCleaner} from './cleaners/images.js';
import {largeFolderCleaner} from './cleaners/large-folders.js';
import {leftoverCleaner} from './cleaners/leftovers.js';
import {systemCleaner} from './cleaners/system.js';
import {trashCleaner} from './cleaners/trash.js';
import {volumeCleaner} from './cleaners/volumes.js';
import {worktreeCleaner} from './cleaners/worktrees.js';
import {parseArguments} from './cli.js';
import {busiestPrograms} from './domain/programs.js';
import {suggestFolders} from './domain/suggest.js';

const now = () => GLib.DateTime.new_now_utc().to_unix();
// What this engine starts, or the engine that started it, never counts as using a folder.
const engine = engineProcess();
const runningPaths = () => processPaths(engine);
const runningCommands = () => processCommands(engine);
const usedPaths = () => [...processPaths(engine), ...openPaths(engine)];
// Without links, as processes report the paths they use.
const home = realPath(GLib.get_home_dir());
const trash = `${realPath(GLib.get_user_data_dir())}/Trash`;
const podman = podmanTool();
// Tests point the engine at a folder that stands for the whole system.
const system = systemTool(GLib.getenv('MITOSHI_SYSTEM_ROOT') ?? '/');

// Worktrees first: removing one takes its build folders with it.
const cleaners = [
    worktreeCleaner({loadConfig, pullRequests, processPaths: runningPaths, now}),
    leftoverCleaner({loadConfig, processPaths: runningPaths, now}),
    cacheCleaner({home, loadConfig, usedPaths, processCommands: runningCommands}),
    imageCleaner({podman}),
    volumeCleaner({podman}),
    emulatorCleaner({home, loadConfig, usedPaths}),
    trashCleaner({trash, loadConfig}),
    systemCleaner({system, now}),
    largeFolderCleaner({
        home,
        loadConfig,
        covered: [
            trash,
            ...['.gradle/caches', '.gradle/wrapper/dists', '.npm/_cacache', '.android/avd',
                '.local/share/containers'].map(folder => `${home}/${folder}`),
        ],
    }),
];

/** Folders the user may want to choose, found by where their Git checkouts are. */
function suggest() {
    const broad = [GLib.UserDirectory.DIRECTORY_DESKTOP, GLib.UserDirectory.DIRECTORY_DOCUMENTS,
        GLib.UserDirectory.DIRECTORY_DOWNLOAD]
        .map(directory => GLib.get_user_special_dir(directory))
        .concat(['Desktop', 'Documents', 'Downloads'].map(name => `${home}/${name}`))
        .filter(path => path !== null)
        .map(realPath);
    return {folders: suggestFolders(findRepositories(home, {skipUnreadable: true}), {home, broad})};
}

const [script] = GLib.filename_from_uri(import.meta.url);

// Every cleaner at the same time, each in an engine of its own.
const engineFor = kind => ({
    argv: ['gjs', '-m', script, 'scan', kind],
    env: {[ENGINE_VARIABLE]: String(engine)},
});
const scanAll = () => scan(inParallel(cleaners, engineFor));

const line = value => print(JSON.stringify(value));

/** Prints what each cleaner found as soon as it is done, one line each. */
function scanEachLine() {
    const ids = new Set();
    scanEach(cleaners, engineFor, (name, {findings, errors}) => {
        for (const {id} of findings) {
            // Cleaning selects by id, so a duplicate could remove the wrong item.
            if (ids.has(id))
                throw new Error(`Duplicate finding id: ${id}`);
            ids.add(id);
        }
        line({check: name, findings, errors: errors.map(message => ({cleaner: name, message}))});
    });
    return null;
}

/** Prints a line before and after each item, then the result. */
async function cleanEachLine(ids) {
    const result = await clean(cleaners, ids, line);
    line({event: 'done', ...result});
    return null;
}

/** The programs using the most processor over one second, and the most memory. */
function programs() {
    const page = pageSize();
    const before = snapshot(page);
    GLib.usleep(1000000);
    return busiestPrograms(before, snapshot(page));
}

const commands = {
    scan: ({kind, each}) => {
        if (each)
            return scanEachLine();
        return kind ? scan(cleaners.filter(({prefix}) => prefix === kind)) : scanAll();
    },
    clean: ({ids, each}) => each ? cleanEachLine(ids) : clean(cleaners, ids),
    suggest,
    programs,
};

try {
    const request = parseArguments(System.programArgs, cleaners.map(({prefix}) => prefix));
    const result = await commands[request.command](request);
    // Line by line commands have printed their lines already.
    if (result !== null)
        print(JSON.stringify(result));
} catch (error) {
    printerr(error.message);
    System.exit(2);
}
