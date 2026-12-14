import {output, run} from './run.js';

/** Disk space the folder uses, without following other file systems. */
export function sizeBytes(path) {
    return Number(output(['du', '--summarize', '--block-size=1', '--one-file-system', '--', path]).split('\t')[0]);
}

/** Like sizeBytes, but counts what it can when parts cannot be read. */
export function readableBytes(path) {
    return folderSizes(path, 0).folders[0]?.sizeBytes ?? 0;
}

/**
 * The sizes of `root` and of the folders under it, `depth` levels down.
 * `unreadable` holds du's complaints about what it could not read.
 */
export function folderSizes(root, depth) {
    const result = run(['du', '--block-size=1', '--one-file-system', `--max-depth=${depth}`, '--null',
        '--', root]);
    const folders = result.stdout.split('\0').filter(record => record !== '').map(record => {
        const tab = record.indexOf('\t');
        return {sizeBytes: Number(record.slice(0, tab)), path: record.slice(tab + 1)};
    });
    return {folders, unreadable: result.stderr.split('\n').filter(line => line !== '')};
}
