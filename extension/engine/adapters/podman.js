import GLib from 'gi://GLib';

import {output, run} from './run.js';

/**
 * The few Podman commands the cleaners need. Nothing is ever forced, so Podman
 * refuses to remove whatever a container uses.
 *
 * @param {string|null} [program] null when Podman is not installed
 */
export function podmanTool(program = GLib.find_program_in_path('podman')) {
    const call = (...args) => output([program, ...args]);
    const json = (...args) => JSON.parse(call(...args)) ?? [];

    function imageUsage() {
        const usage = json('system', 'df', '--format', 'json').find(row => row.Type === 'Images');
        if (!Number.isSafeInteger(usage?.RawSize) || !Number.isSafeInteger(usage?.RawReclaimable))
            throw new Error('Podman did not report the size of its images');
        return usage;
    }

    return {
        installed: () => program !== null,

        images() {
            const images = new Map();
            // An image with several names is listed once for each.
            for (const {Id: id, Names: names, Containers: containers} of json('images', '--format', 'json')) {
                if (!Number.isInteger(containers))
                    throw new Error('Podman did not say which images are in use');
                images.set(id, {id, names: [...names ?? []].sort(), containers});
            }
            return [...images.values()].sort((a, b) => a.id.localeCompare(b.id));
        },
        imageBytes: () => imageUsage().RawSize,
        unusedImageBytes: () => Math.max(0, imageUsage().RawReclaimable),
        /** Returns what Podman said if it left any of them, else null. */
        removeImages(references) {
            const {status, stderr} = run([program, 'rmi', '--', ...references]);
            return status === 0 ? null : stderr.trim();
        },

        unusedVolumes: () => json('volume', 'ls', '--filter', 'dangling=true', '--format', 'json')
            .map(volume => ({name: volume.Name, folder: volume.Mountpoint, created: volume.CreatedAt})),
        // Files in a volume can belong to the container's users, so look from inside Podman's namespace.
        folderBytes: folder => Number(call('unshare', 'du', '--summarize', '--block-size=1',
            '--one-file-system', '--', folder).split('\t')[0]),
        removeVolume: name => call('volume', 'rm', '--', name),
    };
}
