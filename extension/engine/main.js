import System from 'system';

import {loadConfig} from './adapters/config.js';
import {pullRequests} from './adapters/github.js';
import {processPaths} from './adapters/processes.js';
import {scan} from './app/scan.js';
import {worktreeCleaner} from './cleaners/worktrees.js';
import {parseArguments} from './cli.js';

const cleaners = [worktreeCleaner({loadConfig, pullRequests, processPaths})];

try {
    parseArguments(System.programArgs);
    print(JSON.stringify(await scan(cleaners)));
} catch (error) {
    printerr(error.message);
    System.exit(2);
}
