import {findingId} from '../adapters/identity.js';
import {createFinding, Kind} from '../domain/finding.js';
import {madeOnThisComputer} from '../domain/image.js';

/**
 * The Podman images no container uses, as one item: they share layers, so only
 * their total is a size Podman can stand behind.
 *
 * @param {object} dependencies
 * @param {ReturnType<import('../adapters/podman.js').podmanTool>} dependencies.podman
 */
export function imageCleaner({podman}) {
    function inspect() {
        const unused = podman.images().filter(image => image.containers === 0);
        if (unused.length === 0)
            return null;

        const finding = createFinding({
            id: findingId('image', unused.map(image => [image.id, image.names])),
            label: `Unused Podman images (${unused.length})`,
            kind: unused.some(madeOnThisComputer) ? Kind.PERMANENT : Kind.REBUILDABLE,
            sizeBytes: podman.unusedImageBytes(),
            effect: unused.some(madeOnThisComputer)
                ? 'Images built on this computer must be built again; the others download again when needed.'
                : 'Podman downloads them again when a container needs them.',
            details: {images: unused.map(image => image.names[0] ?? image.id.slice(0, 12))},
        });
        // Every name, because Podman will not remove by id an image with several.
        const references = unused.flatMap(image => image.names.length > 0 ? image.names : [image.id]);
        return {finding, references};
    }

    return {
        name: 'Podman images',
        prefix: 'image',
        scan() {
            const current = podman.installed() ? inspect() : null;
            return {findings: current ? [current.finding] : [], errors: []};
        },
        remove(finding) {
            const current = inspect();
            if (current?.finding.id !== finding.id)
                return {removed: false, reason: 'changed since it was checked'};

            const before = podman.imageBytes();
            const refusal = podman.removeImages(current.references);
            const freedBytes = Math.max(0, before - podman.imageBytes());
            return refusal === null
                ? {removed: true, freedBytes}
                : {removed: false, reason: refusal, freedBytes};
        },
    };
}
