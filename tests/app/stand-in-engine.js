// Stands in for desktop/engine/main.js: it takes the same commands and prints the
// same lines, finds what findings.js says and removes nothing: it only notes what
// it was told to remove, and no longer finds that. Every start is written down, so
// a test can see exactly what reached the engine.
import {appendFileSync, existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import process from 'node:process';
import {setTimeout as wait} from 'node:timers/promises';

import {PROGRAMS, SCAN} from './findings.js';

const folder = process.env.MITOSHI_STAND_IN;
const [command, ...args] = process.argv.slice(2);
const mark = name => writeFileSync(join(folder, name), String(process.pid));
const print = value => process.stdout.write(`${JSON.stringify(value)}\n`);

// How long a scan and a removal take, when a test wants to do something meanwhile.
const pace = join(folder, 'pace.json');
const {scanMs = 0, cleanMs = 0} = existsSync(pace) ? JSON.parse(readFileSync(pace, 'utf8')) : {};

appendFileSync(join(folder, 'calls.jsonl'), `${JSON.stringify({command, args, pid: process.pid})}\n`);

const gone = join(folder, 'gone.json');
const goneIds = () => existsSync(gone) ? JSON.parse(readFileSync(gone, 'utf8')) : [];

async function scan() {
    mark('scan-started');
    for (const line of SCAN) {
        await wait(scanMs);
        print({...line, findings: line.findings.filter(finding => !goneIds().includes(finding.id))});
    }
    mark('scan-finished');
}

async function clean(ids) {
    mark('clean-started');
    print({event: 'checking'});
    const found = SCAN.flatMap(line => line.findings);
    const removed = [];
    for (const [index, id] of ids.entries()) {
        const {label, sizeBytes: freedBytes} = found.find(finding => finding.id === id);
        print({event: 'removing', id, label, index, total: ids.length});
        await wait(cleanMs);
        removed.push({id, label, freedBytes});
        writeFileSync(gone, JSON.stringify([...goneIds(), id]));
        print({event: 'removed', id, label, freedBytes});
    }
    const freedBytes = removed.reduce((sum, item) => sum + item.freedBytes, 0);
    print({event: 'done', removed, skipped: [], freedBytes, errors: []});
    mark('clean-finished');
}

const commands = {
    scan,
    clean: () => clean(args.slice(1)),
    programs: () => print(PROGRAMS),
    suggest: () => print({folders: [{path: process.env.MITOSHI_STAND_IN_SUGGESTION, checkouts: 3}]}),
};
await commands[command]();
