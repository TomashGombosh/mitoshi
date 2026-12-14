import GLib from 'gi://GLib';

/**
 * An id standing for everything the user was shown about an item: it stops
 * matching when any part changes.
 */
export function findingId(prefix, ...parts) {
    const digest = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, JSON.stringify(parts), -1);
    return `${prefix}:${digest}`;
}
