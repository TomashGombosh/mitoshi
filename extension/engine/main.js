import GLib from 'gi://GLib';
import System from 'system';

import {loadConfig} from './adapters/config.js';
import {pullRequests} from './adapters/github.js';
import {podmanTool} from './adapters/podman.js';
import {openPaths, processCommands, processPaths} from './adapters/processes.js';
import {output} from './adapters/run.js';
import {clean} from './app/clean.js';
import {scan} from './app/scan.js';
import {cacheCleaner} from './cleaners/caches.js';
import {emulatorCleaner} from './cleaners/emulators.js';
import {imageCleaner} from './cleaners/images.js';
import {largeFolderCleaner} from './cleaners/large-folders.js';
import {leftoverCleaner} from './cleaners/leftovers.js';
import {trashCleaner} from './cleaners/trash.js';
import {volumeCleaner} from './cleaners/volumes.js';
import {worktreeCleaner} from './cleaners/worktrees.js';
import {parseArguments} from './cli.js';

// Without links, as processes report the paths they use.
const realPath = path => output(['realpath', '--canonicalize-missing', '--', path]).replace(/\n$/, '');

const now = () => GLib.DateTime.new_now_utc().to_unix();
const usedPaths = () => [...processPaths(), ...openPaths()];
const home = realPath(GLib.get_home_dir());
const trash = `${realPath(GLib.get_user_data_dir())}/Trash`;
const podman = podmanTool();

// Worktrees first: removing one takes its build folders with it.
const cleaners = [
    worktreeCleaner({loadConfig, pullRequests, processPaths}),
    leftoverCleaner({loadConfig, processPaths, now}),
    cacheCleaner({home, loadConfig, usedPaths, processCommands}),
    imageCleaner({podman}),
    volumeCleaner({podman}),
    emulatorCleaner({home, loadConfig, usedPaths}),
    trashCleaner({trash, loadConfig}),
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

try {
    const {command, ids} = parseArguments(System.programArgs);
    const report = command === 'clean' ? await clean(cleaners, ids) : await scan(cleaners);
    print(JSON.stringify(report));
} catch (error) {
    printerr(error.message);
    System.exit(2);
}
