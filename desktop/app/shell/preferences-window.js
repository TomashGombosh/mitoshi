import process from 'node:process';

import {app, dialog} from 'electron';

import {soon} from '../core/soon.js';
import {pageWindow} from './pages.js';

/** The preferences' window, made when it is asked for. */
export class PreferencesWindow {
    /**
     * @param {object} options
     * @param {() => object} options.view what to show
     * @param {(name: string, value: any) => void} options.act
     * @param {() => void} options.opened
     */
    constructor({view, act, opened}) {
        this._opened = opened;
        this._act = act;
        this.window = null;
        this._show = null;
        this.refresh = soon(() => this._show?.(view()));
    }

    // An app without a place in the Dock is not brought forward with its window.
    _reveal() {
        this.window.show();
        if (process.platform === 'darwin')
            app.focus({steal: true});
    }

    open() {
        if (this.window) {
            this._reveal();
            return;
        }
        const {window, show} = pageWindow('preferences', {
            width: 640,
            height: 720,
            minWidth: 480,
            minHeight: 360,
            title: 'Mitoshi Preferences',
            fullscreenable: false,
        }, {
            ready: () => {
                this._show = show;
                this._opened();
                this._reveal();
            },
            act: (name, value) => {
                if (name === 'close')
                    window.close();
                else
                    this._act(name, value);
            },
        });
        this.window = window;
        window.on('closed', () => {
            this.window = null;
            this._show = null;
        });
    }

    /** @returns {Promise<string|null>} the folder the user picked, or null if they gave up */
    async chooseFolder() {
        const {canceled, filePaths: [path]} = await dialog.showOpenDialog(this.window, {
            title: 'Choose a folder',
            properties: ['openDirectory'],
        });
        return canceled ? null : path;
    }
}
