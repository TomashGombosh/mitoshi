import GLib from 'gi://GLib';

import * as folders from '../adapters/folders.js';
import {findingId} from '../adapters/identity.js';
import {sizeBytes} from '../adapters/size.js';
import {createFinding, Kind} from '../domain/finding.js';
import {isWithin} from '../domain/paths.js';

const AVD_HOME = '.android/avd';

/**
 * Android emulators: each is a settings file and the folder it points to.
 *
 * @param {object} dependencies
 * @param {string} dependencies.home
 * @param {() => {ignore: string[]}} dependencies.loadConfig
 * @param {() => string[]} dependencies.usedPaths
 */
export function emulatorCleaner({home, loadConfig, usedPaths}) {
    const avdHome = `${home}/${AVD_HOME}`;
    const located = new Map();

    function emulators() {
        if (!folders.isPlainFolder(home, AVD_HOME))
            return [];
        const found = folders.namesIn(avdHome)
            .filter(file => file.endsWith('.ini') && folders.isFile(`${avdHome}/${file}`))
            .map(file => {
                const settings = `${avdHome}/${file}`;
                const folder = /^path=(.*)$/m.exec(folders.readText(settings))?.[1] ?? '';
                return {name: file.slice(0, -'.ini'.length), settings, folder};
            })
            // Only a folder of its own, directly here: one stored elsewhere is left alone.
            .filter(({folder}) => folder.endsWith('.avd') &&
                GLib.path_get_dirname(folder) === avdHome && folders.isFolder(folder));
        // Removing one of two that share a folder would take the other's data.
        return found.filter(one => found.every(other => other === one || other.folder !== one.folder));
    }

    function inspect({name, settings, folder}) {
        const {ignore} = loadConfig();
        if (ignore.some(kept => isWithin(folder, [kept]) || isWithin(kept, [folder])))
            return null;

        const size = sizeBytes(folder);
        const inUse = usedPaths().some(used => isWithin(used, [folder]));
        return createFinding({
            id: findingId('emulator', folder, folders.modifiedTime(settings), size),
            label: `Android emulator: ${name}`,
            kind: Kind.PERMANENT,
            sizeBytes: size,
            effect: 'Deletes the emulator and the apps and data stored in it.',
            blockers: inUse ? ['in use'] : [],
            details: {path: folder},
        });
    }

    return {
        name: 'emulators',
        prefix: 'emulator',
        scan() {
            const findings = [];
            const errors = [];
            located.clear();
            for (const emulator of emulators()) {
                try {
                    const finding = inspect(emulator);
                    if (finding) {
                        located.set(finding.id, emulator.name);
                        findings.push(finding);
                    }
                } catch (error) {
                    errors.push(`${emulator.name}: ${error.message}`);
                }
            }
            return {findings, errors};
        },
        remove(finding) {
            const skip = reason => ({removed: false, reason});
            const emulator = emulators().find(other => other.name === located.get(finding.id));
            const current = emulator && inspect(emulator);
            if (!current)
                return skip('no longer there to clean');
            if (current.blockers.length > 0)
                return skip(current.blockers.join(', '));
            if (current.id !== finding.id)
                return skip('changed since it was checked');

            folders.removeFolder(emulator.folder);
            folders.removeFile(emulator.settings);
            return {removed: true, freedBytes: current.sizeBytes};
        },
    };
}
