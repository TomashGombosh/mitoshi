import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {isAbsolute} from 'node:path';
import process from 'node:process';

import {realPath} from '../../adapters/folders.js';

function baseFolder(variable, usual) {
    const chosen = process.env[variable] ?? '';
    // The XDG rules say to pass over anything but a full path.
    return isAbsolute(chosen) ? chosen : `${homedir()}/${usual}`;
}

const configFolder = () => baseFolder('XDG_CONFIG_HOME', '.config');

/** Where things live, shared with the GNOME extension. */
export const places = () => ({
    settings: `${configFolder()}/mitoshi-cleaner/config.json`,
    // For the app that shows the scan: the engine itself does not keep one.
    lastScan: `${baseFolder('XDG_CACHE_HOME', '.cache')}/mitoshi-cleaner/last-scan.json`,
    // Without links, as processes report the paths they use.
    trash: `${realPath(baseFolder('XDG_DATA_HOME', '.local/share'))}/Trash`,
});

/** The user's Desktop, Documents and Downloads, whatever their language calls them. */
export function broadFolders() {
    let listed = '';
    try {
        listed = readFileSync(`${configFolder()}/user-dirs.dirs`, 'utf8');
    } catch {
        // Not every desktop writes it.
    }
    // XDG_DOCUMENTS_DIR="$HOME/Dokumente"
    return [...listed.matchAll(/^\s*XDG_(?:DESKTOP|DOCUMENTS|DOWNLOAD)_DIR\s*=\s*"(\$HOME)?(\/[^"]*)"/gm)]
        .map(([, inHome, path]) => inHome ? `${homedir()}${path}` : path)
        .concat(['Desktop', 'Documents', 'Downloads'].map(name => `${homedir()}/${name}`));
}
