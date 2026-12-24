import process from 'node:process';

import {screen} from 'electron';

import {WOLF_POSITIONS, wolfPlace} from '../../../extension/engine/domain/settings.js';
import {pageWindow, TOOL_WINDOW} from './pages.js';

const SIZE = 256;

/**
 * The wolf on the desktop: over the other windows in a corner of the main display,
 * and nothing but a picture. Clicks go to what is behind him, he never takes the
 * keyboard, and he is in no list of windows.
 */
export class WolfWindow {
    constructor() {
        this._pose = 'watch';
        this._position = WOLF_POSITIONS[0];
        const {window, show} = pageWindow('wolf', {
            width: SIZE,
            height: SIZE,
            title: 'Mitoshi on the desktop',
            type: TOOL_WINDOW,
            transparent: true,
            frame: false,
            hasShadow: false,
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            focusable: false,
            skipTaskbar: true,
            alwaysOnTop: true,
        }, {ready: () => this._ready()});
        this.window = window;
        this._show = show;
        this._isReady = false;
        this._isWanted = true;
        window.setIgnoreMouseEvents(true);
        if (process.platform === 'darwin') {
            window.setHiddenInMissionControl(true);
            // On every desktop, but not over an app that fills the screen.
            window.setVisibleOnAllWorkspaces(true, {skipTransformProcessType: true});
        }
        this._stand = () => {
            const {x, y} = wolfPlace(this._position, screen.getPrimaryDisplay().workArea, SIZE);
            window.setBounds({x, y, width: SIZE, height: SIZE});
        };
        for (const event of ['display-added', 'display-removed', 'display-metrics-changed'])
            screen.on(event, this._stand);
        this._stand();
    }

    _ready() {
        this._isReady = true;
        this._show({pose: this._pose});
        this.visible = this._isWanted;
    }

    get visible() {
        return this._isWanted;
    }

    set visible(visible) {
        this._isWanted = visible;
        if (!visible)
            this.window.hide();
        else if (this._isReady)
            this.window.showInactive();
    }

    set pose(pose) {
        if (pose === this._pose)
            return;
        this._pose = pose;
        if (this._isReady)
            this._show({pose});
    }

    /** @param {string|{x: number, y: number}} position see `wolfPlace` */
    set position(position) {
        this._position = position;
        this._stand();
    }
}
