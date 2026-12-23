import {screen} from 'electron';

import {panelPlace} from '../core/place.js';
import {soon} from '../core/soon.js';
import {pageWindow, TOOL_WINDOW} from './pages.js';

const WIDTH = 420;
// A click on the tray icon first takes the focus from the panel, which closes it.
const SAME_CLICK_MS = 300;

/** The panel's window: beside the tray icon, as high as what it shows, and gone when the user turns elsewhere. */
export class PanelWindow {
    /**
     * @param {object} options
     * @param {() => object} options.view what to show
     * @param {(name: string, value: any) => void} options.act
     * @param {(window: import('electron').BrowserWindow) => void} options.openMenu
     * @param {() => {x: number, y: number, width: number, height: number}} options.iconBounds
     * @param {() => void} options.opened
     * @param {() => void} options.closed
     */
    constructor({view, act, openMenu, iconBounds, opened, closed}) {
        this._iconBounds = iconBounds;
        this._opened = opened;
        this._closed = closed;
        this._height = 480;
        this._isOpen = false;
        this._isReady = false;
        this._closedAt = 0;
        const {window, show} = pageWindow('panel', {
            width: WIDTH,
            height: this._height,
            title: 'Mitoshi',
            type: TOOL_WINDOW,
            frame: false,
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            alwaysOnTop: true,
        }, {
            ready: () => {
                this._isReady = true;
                this.refresh();
            },
            act: (name, value) => {
                const own = {
                    drawn: () => this._drawn(value),
                    fit: () => this._fit(value),
                    close: () => this.close(),
                    menu: () => openMenu(window),
                };
                if (Object.hasOwn(own, name))
                    own[name]();
                else
                    act(name, value);
            },
        });
        this.window = window;
        window.on('blur', () => this.close());
        // Alt+F4 closes the panel, not the app.
        window.on('close', event => {
            if (this._isOpen) {
                event.preventDefault();
                this.close();
            }
        });
        /** Shows what changed, if someone can see it. */
        this.refresh = soon(() => this._isOpen && this._isReady && show(view()));
    }

    get isOpen() {
        return this._isOpen;
    }

    toggle() {
        if (this._isOpen)
            this.close();
        else if (Date.now() - this._closedAt > SAME_CLICK_MS)
            this.open();
    }

    /** The window appears once its page has drawn what there is to show now. */
    open() {
        if (this._isOpen) {
            if (this.window.isVisible())
                this.window.focus();
            return;
        }
        this._isOpen = true;
        this._opened();
        this.refresh();
    }

    close() {
        if (!this._isOpen)
            return;
        this._isOpen = false;
        this._closedAt = Date.now();
        this.window.hide();
        this._closed();
    }

    _drawn(height) {
        this._fit(height);
        if (!this._isOpen || this.window.isVisible())
            return;
        this._stand();
        this.window.show();
    }

    _fit(height) {
        if (!Number.isFinite(height) || height < 1 || height === this._height)
            return;
        this._height = height;
        if (this.window.isVisible())
            this._stand();
    }

    _stand() {
        const icon = this._iconBounds();
        const {workArea} = screen.getDisplayNearestPoint({x: icon.x + icon.width / 2, y: icon.y + icon.height / 2});
        this.window.setBounds(panelPlace(icon, workArea, {width: WIDTH, height: this._height}));
    }
}
