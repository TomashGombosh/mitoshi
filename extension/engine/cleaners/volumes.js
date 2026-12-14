import {findingId} from '../adapters/identity.js';
import {createFinding, Kind} from '../domain/finding.js';

/**
 * The Podman volumes no container uses, each on its own: they hold data.
 *
 * @param {object} dependencies
 * @param {ReturnType<import('../adapters/podman.js').podmanTool>} dependencies.podman
 */
export function volumeCleaner({podman}) {
    const located = new Map();

    function inspect({name, folder, created}) {
        const size = podman.folderBytes(folder);
        // A volume created without a name gets 64 random characters.
        const shown = /^[0-9a-f]{64}$/.test(name) ? `${name.slice(0, 12)} (unnamed)` : name;
        return createFinding({
            id: findingId('volume', name, created, size),
            label: `Podman volume: ${shown}`,
            kind: Kind.PERMANENT,
            sizeBytes: size,
            effect: 'The data stored in this volume is lost.',
            details: {name, created},
        });
    }

    return {
        name: 'Podman volumes',
        prefix: 'volume',
        scan() {
            const findings = [];
            const errors = [];
            located.clear();
            for (const volume of podman.installed() ? podman.unusedVolumes() : []) {
                try {
                    const finding = inspect(volume);
                    located.set(finding.id, volume.name);
                    findings.push(finding);
                } catch (error) {
                    errors.push(`${volume.name}: ${error.message}`);
                }
            }
            return {findings, errors};
        },
        remove(finding) {
            const skip = reason => ({removed: false, reason});
            const volume = podman.unusedVolumes().find(other => other.name === located.get(finding.id));
            if (!volume)
                return skip('in use or already removed');
            const current = inspect(volume);
            if (current.id !== finding.id)
                return skip('changed since it was checked');

            podman.removeVolume(volume.name);
            return {removed: true, freedBytes: current.sizeBytes};
        },
    };
}
