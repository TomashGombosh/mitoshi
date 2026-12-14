import {isFolder} from '../adapters/folders.js';
import {findingId} from '../adapters/identity.js';
import {folderSizes, readableBytes} from '../adapters/size.js';
import {createFinding, Kind} from '../domain/finding.js';
import {largeFolders, outermost, withoutFolders} from '../domain/large-folders.js';
import {isWithin} from '../domain/paths.js';

const THRESHOLD_BYTES = 5 * 1024 ** 3;

/**
 * Other large folders in the home folder. They are reported and never removed,
 * so this cleaner has no `remove`.
 *
 * @param {object} dependencies
 * @param {string} dependencies.home
 * @param {() => {projectFolders: string[], ignore: string[]}} dependencies.loadConfig
 * @param {string[]} dependencies.covered folders other cleaners already report
 * @param {number} [dependencies.thresholdBytes]
 */
export function largeFolderCleaner({home, loadConfig, covered, thresholdBytes = THRESHOLD_BYTES}) {
    return {
        name: 'large folders',
        prefix: 'folder',
        scan() {
            const {projectFolders, ignore} = loadConfig();
            const excluded = outermost([...covered, ...projectFolders, ...ignore]
                .filter(path => path !== home && isWithin(path, [home]) && isFolder(path)));
            const {folders, unreadable} = folderSizes(home, 2);
            const apart = excluded.map(path => ({path, sizeBytes: readableBytes(path)}));
            const shown = largeFolders(withoutFolders(folders, apart), home, thresholdBytes);
            const findings = shown.map(({path, sizeBytes}) =>
                createFinding({
                    id: findingId('folder', path),
                    label: `~/${path.slice(home.length + 1)}`,
                    kind: Kind.REPORT,
                    sizeBytes,
                    details: {path},
                }));
            // What cannot be read inside an excluded folder does not change the report.
            const missed = unreadable.filter(line => !excluded.some(path => line.includes(`${path}/`)));
            const errors = missed.length === 0 ? [] : ['Some folders could not be read, so sizes may be low'];
            return {findings, errors};
        },
    };
}
