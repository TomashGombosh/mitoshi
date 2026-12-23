import {readFile} from 'node:fs/promises';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

import {app, BrowserWindow, protocol, session} from 'electron';

import '../core/log.js';

const SCHEME = 'mitoshi';
const ROOT = new URL('../../../', import.meta.url);

// All that the pages can load. Everything else in the app and on the disk stays out of reach.
const FILES = /^\/(?:desktop\/app\/pages\/[a-z]+\.(?:html|css|js)|assets\/design-tokens\.css|extension\/wolf\/(?:motion\.js|mitoshi-[a-z-]+\.png))$/;
const TYPES = {html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png'};
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; " +
    "form-action 'none'; frame-ancestors 'none'";

/** A window that is in no list of windows: not in Mission Control, and not behind Alt+Tab. */
export const TOOL_WINDOW = process.platform === 'win32' ? 'toolbar' : 'panel';

const addressOf = page => `${SCHEME}://app/desktop/app/pages/${page}.html`;

/** Has to be called before the app is ready. */
export const registerPages = () => protocol.registerSchemesAsPrivileged([
    {scheme: SCHEME, privileges: {standard: true, secure: true}},
]);

export async function answer({url, method}) {
    const {host, pathname} = new URL(url);
    if (method !== 'GET' || host !== 'app' || !FILES.test(pathname))
        return new Response(null, {status: 404});
    return new Response(await readFile(fileURLToPath(new URL(`.${pathname}`, ROOT))), {headers: {
        'content-type': `${TYPES[pathname.split('.').at(-1)]}; charset=utf-8`,
        'content-security-policy': POLICY,
        'x-content-type-options': 'nosniff',
    }});
}

let pagesSession = null;

// Kept in memory: the pages have nothing to remember.
function sessionForPages() {
    if (!pagesSession) {
        pagesSession = session.fromPartition('pages');
        pagesSession.protocol.handle(SCHEME, answer);
        pagesSession.setPermissionRequestHandler((_contents, _permission, decide) => decide(false));
        pagesSession.setPermissionCheckHandler(() => false);
    }
    return pagesSession;
}

/**
 * A window that shows one of the app's own pages and can go nowhere else. The page
 * runs in a sandbox, without Node.js.
 *
 * @param {string} page
 * @param {object} options for the BrowserWindow
 * @param {{act?: (name: string, value: any) => void, ready: () => void}} handlers `act` is
 *     called with what the page asks for, `ready` once it can show something
 * @returns {{window: BrowserWindow, show: (what: object) => void}}
 */
export function pageWindow(page, options, {act = () => {}, ready}) {
    const window = new BrowserWindow({
        show: false,
        ...options,
        webPreferences: {
            session: sessionForPages(),
            preload: fileURLToPath(new URL('../preload.cjs', import.meta.url)),
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            spellcheck: false,
            devTools: !app.isPackaged,
        },
    });
    const {webContents} = window;
    webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    webContents.on('will-navigate', event => event.preventDefault());
    const isOurs = event => event.senderFrame?.url === addressOf(page);
    webContents.ipc.on('ready', event => isOurs(event) && ready());
    // A page gone wrong must not end the app, least of all during a cleanup.
    const failed = error => logError(error, 'Mitoshi could not do what its page asked for');
    webContents.ipc.on('act', (event, name, value) => {
        if (!isOurs(event))
            return;
        try {
            Promise.resolve(act(name, value)).catch(failed);
        } catch (error) {
            failed(error);
        }
    });
    window.loadURL(addressOf(page));
    return {window, show: what => !window.isDestroyed() && webContents.send('show', what)};
}
