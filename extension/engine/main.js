import System from 'system';

import {scan} from './app/scan.js';
import {parseArguments} from './cli.js';

// Cleaners are added here as they are written.
const cleaners = [];

try {
    parseArguments(System.programArgs);
    print(JSON.stringify(await scan(cleaners)));
} catch (error) {
    printerr(error.message);
    System.exit(2);
}
