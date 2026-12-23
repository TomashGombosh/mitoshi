import {basename, normalize} from 'node:path';

import {app, Notification, powerMonitor, shell} from 'electron';

/** Whether the app opens at login. The system keeps this, so it is always asked. */
export const login = {
    // From a checkout this would be Electron, not Mitoshi.
    get available() {
        return app.isPackaged;
    },
    get on() {
        return this.available && app.getLoginItemSettings().openAtLogin;
    },
    set on(on) {
        app.setLoginItemSettings({openAtLogin: on});
    },
};

export const power = {
    get onBattery() {
        return powerMonitor.onBatteryPower;
    },
    // Electron cannot tell. As in the extension, what is not known counts as no.
    powerSaver: false,
};

/** @param {string} folder with `/` between its parts, as the engine writes paths */
export function openFolder(folder) {
    const path = normalize(folder);
    // To macOS a folder with an ending can be a program: show where it is, never start it.
    if (/\.[^.]+$/.test(basename(path)))
        shell.showItemInFolder(path);
    else
        shell.openPath(path);
}

export function notify({title, body}, clicked) {
    const notification = new Notification({title, body});
    notification.on('click', clicked);
    notification.show();
}
