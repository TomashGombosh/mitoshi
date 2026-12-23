import {createHash} from 'node:crypto';

/**
 * An id standing for everything the user was shown about an item: it stops
 * matching when any part changes. The same parts give the GNOME engine's id.
 */
export const findingId = (prefix, ...parts) =>
    `${prefix}:${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
