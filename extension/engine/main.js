import System from 'system';

import {loadConfig} from './adapters/config.js';
import {pullRequests} from './adapters/github.js';
import {processPaths} from './adapters/processes.js';
import {clean} from './app/clean.js';
import {scan} from './app/scan.js';
import {worktreeCleaner} from './cleaners/worktrees.js';
import {parseArguments} from './cli.js';

const cleaners = [worktreeCleaner({loadConfig, pullRequests, processPaths})];

try {
    const {command, ids} = parseArguments(System.programArgs);
    const report = command === 'clean' ? await clean(cleaners, ids) : await scan(cleaners);
    print(JSON.stringify(report));
} catch (error) {
    printerr(error.message);
    System.exit(2);
}
