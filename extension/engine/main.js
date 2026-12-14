import GLib from 'gi://GLib';
import System from 'system';

import {loadConfig} from './adapters/config.js';
import {pullRequests} from './adapters/github.js';
import {processPaths} from './adapters/processes.js';
import {clean} from './app/clean.js';
import {scan} from './app/scan.js';
import {leftoverCleaner} from './cleaners/leftovers.js';
import {worktreeCleaner} from './cleaners/worktrees.js';
import {parseArguments} from './cli.js';

const now = () => GLib.DateTime.new_now_utc().to_unix();

// Worktrees first: removing one takes its build folders with it.
const cleaners = [
    worktreeCleaner({loadConfig, pullRequests, processPaths}),
    leftoverCleaner({loadConfig, processPaths, now}),
];

try {
    const {command, ids} = parseArguments(System.programArgs);
    const report = command === 'clean' ? await clean(cleaners, ids) : await scan(cleaners);
    print(JSON.stringify(report));
} catch (error) {
    printerr(error.message);
    System.exit(2);
}
