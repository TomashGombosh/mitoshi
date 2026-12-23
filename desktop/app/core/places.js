import {homedir} from 'node:os';
import path from 'node:path';
import process from 'node:process';

const NAME = 'mitoshi-cleaner';

// Where each system wants settings, what can be made again, and what only this computer needs.
const FOLDERS = {
    darwin: (env, home) => ({
        settings: `${home}/Library/Application Support`,
        cache: `${home}/Library/Caches`,
        state: `${home}/Library/Application Support`,
    }),
    win32: (env, home) => ({
        settings: env.APPDATA || path.win32.join(home, 'AppData', 'Roaming'),
        cache: env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local'),
        state: env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local'),
    }),
    // The same as the extension's, to work on the app there.
    linux(env, home) {
        // The XDG rules say to pass over anything but a full path.
        const folder = (name, usual) => path.posix.isAbsolute(env[name] ?? '') ? env[name] : `${home}/${usual}`;
        return {
            settings: folder('XDG_CONFIG_HOME', '.config'),
            cache: folder('XDG_CACHE_HOME', '.cache'),
            state: folder('XDG_STATE_HOME', '.local/state'),
        };
    },
};

/** The files the app keeps. The engine reads the same settings file. */
export function placesOn(platform = process.platform, env = process.env, home = homedir()) {
    const {settings, cache, state} = (FOLDERS[platform] ?? FOLDERS.linux)(env, home);
    const {join} = platform === 'win32' ? path.win32 : path.posix;
    return {
        settings: join(settings, NAME, 'config.json'),
        lastScan: join(cache, NAME, 'last-scan.json'),
        state: join(state, NAME, 'state.json'),
        // What the built-in browser writes for itself.
        browser: join(cache, NAME, 'browser'),
    };
}
