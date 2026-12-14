import {output} from './run.js';

/** Disk space the folder uses, without following other file systems. */
export function sizeBytes(path) {
    return Number(output(['du', '--summarize', '--block-size=1', '--one-file-system', '--', path]).split('\t')[0]);
}
