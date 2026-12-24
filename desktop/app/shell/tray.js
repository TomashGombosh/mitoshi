import process from 'node:process';
import {fileURLToPath} from 'node:url';

import {Menu, nativeImage, nativeTheme, Tray} from 'electron';

// The icon for each pose, as in the extension; the others use the plain one.
const POSE_ICONS = {guard: 'mitoshi-guard', howl: 'mitoshi-howl', patrol: 'mitoshi-patrol'};

function iconFor(pose) {
    const name = POSE_ICONS[pose] ?? 'mitoshi';
    // macOS colours a template picture itself. Windows does not, and its taskbar can be
    // dark while its windows are light.
    const file = process.platform === 'win32'
        ? `${name}-${nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'light' : 'dark'}.ico`
        : `${name}Template.png`;
    const image = nativeImage.createFromPath(fileURLToPath(new URL(`../icons/${file}`, import.meta.url)));
    if (image.isEmpty())
        throw new Error(`There is no icon ${file}. Run npm run icons in desktop/app.`);
    return image;
}

/** The icon in the menu bar or the notification area: a click opens the panel, the other button the menu. */
export class TrayIcon {
    /**
     * @param {object} options
     * @param {() => void} options.togglePanel
     * @param {() => void} options.openPanel
     * @param {(visible: boolean) => void} options.showWolf
     * @param {() => void} options.openPreferences
     * @param {() => void} options.quit
     */
    constructor({togglePanel, openPanel, showWolf, openPreferences, quit}) {
        this._pose = 'watch';
        this.menu = Menu.buildFromTemplate([
            {label: 'Open Mitoshi', click: openPanel},
            {type: 'separator'},
            {label: 'Show Mitoshi', type: 'checkbox', checked: true, click: item => showWolf(item.checked)},
            {label: 'Preferences', click: openPreferences},
            {type: 'separator'},
            {label: 'Quit', click: quit},
        ]);
        this.icon = new Tray(iconFor(this._pose));
        this.icon.setToolTip('Mitoshi');
        if (process.platform === 'darwin')
            this.icon.setIgnoreDoubleClickEvents(true);
        this.icon.on('click', togglePanel);
        this.icon.on('right-click', () => this.icon.popUpContextMenu(this.menu));
        nativeTheme.on('updated', () => this.icon.setImage(iconFor(this._pose)));
    }

    get bounds() {
        return this.icon.getBounds();
    }

    get pose() {
        return this._pose;
    }

    set pose(pose) {
        if (pose === this._pose)
            return;
        this._pose = pose;
        this.icon.setImage(iconFor(pose));
    }

    set toolTip(text) {
        this.icon.setToolTip(text);
    }
}
