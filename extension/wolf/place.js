/* global global */

import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {saveSetting, wolfPosition} from '../engine/adapters/settings-file.js';
import {WOLF_POSITIONS, wolfPlace} from '../engine/domain/settings.js';
import {SettingWatch} from '../monitor/settings.js';
import {WolfMove} from './move.js';

const WOLF_SIZE = 256;

/**
 * Keeps the wolf where the user wants him on the main display: where the settings
 * file says, or where the user drops him, which is then saved there.
 */
export class WolfPlace {
    /** @param {St.Widget} wolf */
    constructor(wolf) {
        this._wolf = wolf;
        this._position = WOLF_POSITIONS[0];
        this._move = null;
        this._saving = Promise.resolve();
        // Ends with the wolf too: when the session ends he goes before this does.
        global.display.connectObject('workareas-changed', () => {
            // Also sent when a workspace comes or goes, which is no reason to end a move.
            if (this._move && !this._area()?.equal(this._move.area)) {
                this._move.destroy();
                this._move = null;
            }
            this._stand();
        }, wolf);
        this._stand();
        this._watch = new SettingWatch({
            pick: wolfPosition,
            changed: position => {
                this._position = position;
                this._stand();
            },
        });
    }

    /** Lets the user drag him, or move him with the arrow keys, until he is dropped or put back. */
    move() {
        const area = this._area();
        if (!area || this._move)
            return;
        const move = new WolfMove({
            wolf: this._wolf,
            area,
            done: position => {
                this._move = null;
                if (position)
                    this._keep(position);
                else
                    this._stand();
            },
        });
        this._move = move.begin() ? move : null;
    }

    _area() {
        const index = Main.layoutManager.primaryIndex;
        return index < 0 ? null : Main.layoutManager.getWorkAreaForMonitor(index);
    }

    _stand() {
        const area = this._area();
        // While the user moves him he is in their hands.
        if (!area || this._move)
            return;
        const size = WOLF_SIZE * St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const {x, y} = wolfPlace(this._position, area, size);
        this._wolf.set_size(size, size);
        this._wolf.set_position(x, y);
    }

    _keep(position) {
        const before = this._position;
        this._position = position;
        this._stand();
        // One after another, so the last place wins.
        this._saving = this._saving.then(() => saveSetting('wolfPosition', position)).catch(error => {
            // Turned off since.
            if (!this._wolf)
                return;
            this._position = before;
            this._stand();
            Main.notifyError('Mitoshi’s new place could not be saved', error.message);
        });
    }

    /** A drag under way ends and saves nothing. A place already dropped is still saved. */
    destroy() {
        global.display.disconnectObject(this._wolf);
        this._watch.destroy();
        this._move?.destroy();
        this._move = null;
        this._wolf = null;
    }
}
