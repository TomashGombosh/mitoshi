import {homedir} from 'node:os';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

import {clean} from '../../extension/engine/app/clean.js';
import {registerFinding, scan} from '../../extension/engine/app/scan.js';
import {parseArguments, USAGE} from '../../extension/engine/cli.js';
import {suggestFolders} from '../../extension/engine/domain/suggest.js';
import {loadAskGitHub, loadConfig as readConfig} from './adapters/config.js';
import {realPath} from './adapters/folders.js';
import {pullRequests} from './adapters/github.js';
import {ENGINE_VARIABLE, inParallel, scanEach} from './adapters/parallel.js';
import {podmanTool} from './adapters/podman.js';
import {findRepositories} from './adapters/repositories.js';
import {
    cacheCleaner, emulatorCleaner, imageCleaner,
    largeFolderCleaner, leftoverCleaner, systemCleaner,
    trashCleaner, volumeCleaner, worktreeCleaner,
} from './cleaners.js';
import {systemFor} from './system.js';

const line = value => console.log(JSON.stringify(value));

/** The same cleaners in the same order as in extension/engine/main.js. */
function cleanersFor({places, engineProcess, openPaths, processCommands, processPaths, systemTool}) {
    const now = () => Math.floor(Date.now() / 1000);
    // What this engine starts, or the engine that started it, never counts as using a folder.
    const engine = engineProcess();
    const runningPaths = () => processPaths(engine);
    const runningCommands = () => processCommands(engine);
    const usedPaths = () => [...processPaths(engine), ...openPaths(engine)];
    // Without links, as processes report the paths they use.
    const home = realPath(homedir());
    const {settings, trash} = places();
    const podman = podmanTool();
    // Tests list system files from a folder of their own. The variable moves what is
    // listed and nothing else: the helper's path is fixed.
    const system = systemTool({root: process.env.MITOSHI_SYSTEM_ROOT ?? '/'});

    // The cleaners name what they find without links. A folder to leave alone counts by
    // the name the user gave it and by where that leads, as either can lie in a finding.
    const loadConfig = () => {
        const {projectFolders, ignore} = readConfig(settings);
        return {projectFolders, ignore: [...new Set([...ignore, ...ignore.map(realPath)])]};
    };
    // Null is what the adapter answers when GitHub cannot be asked.
    const askedPullRequests = repositories =>
        loadAskGitHub(settings) ? pullRequests(repositories) : repositories.map(() => null);

    // Worktrees first: removing one takes its build folders with it.
    return [
        worktreeCleaner({loadConfig, pullRequests: askedPullRequests, processPaths: runningPaths, now}),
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
}

/** Folders the user may want to choose, found by where their Git checkouts are. */
function suggest({broadFolders}) {
    const home = realPath(homedir());
    const broad = broadFolders().map(realPath);
    return {folders: suggestFolders(findRepositories(home, {skipUnreadable: true}), {home, broad})};
}

// Every cleaner at the same time, each in an engine of its own.
const engineFor = engine => kind => ({
    argv: [process.execPath, fileURLToPath(import.meta.url), 'scan', kind],
    env: {[ENGINE_VARIABLE]: String(engine)},
});

/** Prints what each cleaner found as soon as it is done, one line each. */
async function scanEachLine(cleaners, engine) {
    const ids = new Set();
    await scanEach(cleaners, engineFor(engine), (name, {findings, errors}) => {
        for (const {id} of findings)
            registerFinding(ids, id);
        line({check: name, findings, errors: errors.map(message => ({cleaner: name, message}))});
    });
    return null;
}

/** Prints a line before and after each item, then the result. */
async function cleanEachLine(cleaners, ids) {
    const result = await clean(cleaners, ids, line);
    line({event: 'done', ...result});
    return null;
}

async function answer(args) {
    const system = systemFor();
    const cleaners = cleanersFor(system);
    const {command, kind, each, ids} = parseArguments(args, cleaners.map(({prefix}) => prefix));
    const commands = {
        scan() {
            if (each)
                return scanEachLine(cleaners, system.engineProcess());
            return scan(kind ? cleaners.filter(({prefix}) => prefix === kind)
                : inParallel(cleaners, engineFor(system.engineProcess())));
        },
        clean: () => each ? cleanEachLine(cleaners, ids) : clean(cleaners, ids),
        suggest: () => suggest(system),
        programs: () => system.programs(),
    };
    return commands[command]();
}

// Whoever reads the lines may go away. A cleanup that has started is finished all the same.
process.stdout.on('error', () => {});

try {
    const result = await answer(process.argv.slice(2));
    // Line by line commands have printed their lines already.
    if (result !== null)
        line(result);
} catch (error) {
    console.error(error.message === USAGE ? USAGE.replace('gjs -m', 'node') : error.message);
    // Not `exit`, which could cut off what is still being printed.
    process.exitCode = 2;
}
