import * as folders from '../adapters/folders.js';
import {findingId} from '../adapters/identity.js';
import {readableBytes} from '../adapters/size.js';
import {createFinding, Kind} from '../domain/finding.js';
import {isWithin} from '../domain/paths.js';

/**
 * The home folder's Trash, as one item.
 *
 * @param {object} dependencies
 * @param {string} dependencies.trash the Trash folder
 * @param {() => {ignore: string[]}} dependencies.loadConfig
 * @param {(paths: string[]) => void} [dependencies.removePaths]
 */
export function trashCleaner({trash, loadConfig, removePaths = folders.removePaths}) {
    const files = `${trash}/files`;
    const records = `${trash}/info`;

    function inspect() {
        const {ignore} = loadConfig();
        if (![trash, files, records].every(folders.isFolder) ||
            ignore.some(kept => isWithin(trash, [kept]) || isWithin(kept, [trash])))
            return null;
        const names = folders.namesIn(files).sort();
        if (names.length === 0)
            return null;

        // When each was thrown away, so that a namesake is not mistaken for it.
        const thrown = folders.namesIn(records).sort()
            .map(record => [record, folders.modifiedTime(`${records}/${record}`)]);
        const finding = createFinding({
            id: findingId('trash', names, thrown),
            label: `Trash (${names.length} ${names.length === 1 ? 'item' : 'items'})`,
            kind: Kind.PERMANENT,
            effect: 'Empties the Trash. The files cannot be restored.',
            // Something unreadable must not hide the rest of the Trash.
            sizeBytes: readableBytes(files),
            details: {path: trash},
        });
        return {finding, names};
    }

    return {
        name: 'Trash',
        prefix: 'trash',
        scan() {
            const current = inspect();
            return {findings: current ? [current.finding] : [], errors: []};
        },
        remove(finding) {
            const current = inspect();
            if (current?.finding.id !== finding.id)
                return {removed: false, reason: 'changed since it was checked'};

            // Exactly what was listed: anything thrown away from now on stays.
            removePaths(current.names.map(name => `${files}/${name}`));
            const left = current.names.filter(name => folders.exists(`${files}/${name}`));
            // What could not be deleted keeps its record, so it can still be restored.
            removePaths(current.names.filter(name => !left.includes(name))
                .map(name => `${records}/${name}.trashinfo`));

            const freedBytes = Math.max(0, current.finding.sizeBytes - readableBytes(files));
            return left.length === 0
                ? {removed: true, freedBytes: current.finding.sizeBytes}
                : {removed: false, reason: `${left.length} could not be deleted`, freedBytes};
        },
    };
}
