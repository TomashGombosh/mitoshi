// A home folder of its own for an app under test, so that nothing of the user's is
// read or written: not their settings, not their last scan, not their folders.
import {mkdirSync, mkdtempSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';

/** @returns {{folder: string, home: string, env: object, remove: () => void}} */
export function temporaryHome() {
    // By its full name: Windows may give the temporary folder a short one, such as RUNNER~1.
    const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'mitoshi-app-')));
    const home = join(folder, 'home');
    mkdirSync(home);
    return {
        folder,
        home,
        env: {
            ...process.env,
            HOME: home,
            USERPROFILE: home,
            APPDATA: join(home, 'AppData', 'Roaming'),
            LOCALAPPDATA: join(home, 'AppData', 'Local'),
            XDG_CONFIG_HOME: '',
            XDG_CACHE_HOME: '',
            XDG_STATE_HOME: '',
        },
        remove() {
            try {
                rmSync(folder, {recursive: true, force: true, maxRetries: 10, retryDelay: 300});
            } catch {
                // Windows holds on to a file of a program that has just ended. The system clears it later.
            }
        },
    };
}
