// Runs the commands it is given as JSON at the same time, and prints their
// results as JSON in the same order. Only `runAll` in adapters/run.js starts it.
import {readFileSync} from 'node:fs';
import process from 'node:process';

import {start} from './adapters/run.js';

const {commands, limit} = JSON.parse(readFileSync(0, 'utf8'));
const waiting = [...commands.entries()];
const results = [];

async function takeTurns() {
    while (waiting.length > 0) {
        const [index, {argv, ...options}] = waiting.shift();
        // One that cannot start has failed, and says nothing about the others.
        results[index] = await start(argv, options)
            .catch(error => ({status: -1, stdout: '', stderr: error.message}));
    }
}

await Promise.all(Array.from({length: limit}, takeTurns));
process.stdout.write(JSON.stringify(results));
