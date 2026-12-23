/* global global */

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {wolfPlace, wolfPositionAt} from '../engine/domain/settings.js';
import {text} from '../ui/widgets.js';

const HINT = 'Drag Mitoshi to a new place, or move him with the arrow keys and press Enter. Esc puts him back.';
// Before the display's scale.
const HINT_MARGIN = 24;
const KEY_STEP = 24;

const ARROWS = new Map([
    [Clutter.KEY_Left, [-1, 0]],
    [Clutter.KEY_Right, [1, 0]],
    [Clutter.KEY_Up, [0, -1]],
    [Clutter.KEY_Down, [0, 1]],
]);
const KEEP_KEYS = [Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space];

const slotOf = event => event.get_event_sequence()?.get_slot() ?? null;

/**
 * The moment in which the user can move the wolf. Clicks pass through him, so he
 * cannot notice a press himself: a cover over the whole screen takes every press,
 * touch and key until he is dropped or put back.
 */
export class WolfMove {
    /**
     * @param {object} options
     * @param {St.Widget} options.wolf
     * @param {{x: number, y: number, width: number, height: number}} options.area where he may stand
     * @param {(position: string|{x: number, y: number}|null) => void} options.done
     *     called once, when it is over, with where he was dropped or null to put him back
     */
    constructor({wolf, area, done}) {
        this._wolf = wolf;
        this.area = area;
        this._done = done;
        this._scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        // The press that holds him, by mouse or by one finger.
        this._held = null;
        this._cover = new St.Widget({
            reactive: true,
            can_focus: true,
            accessible_name: HINT,
            width: global.stage.width,
            height: global.stage.height,
        });
        this._frame = new St.Bin({
            style_class: 'mitoshi-move-frame',
            width: wolf.width,
            height: wolf.height,
            child: new St.Widget({style_class: 'mitoshi-move-line', x_expand: true, y_expand: true}),
        });
        this._cover.add_child(this._frame);
        this._cover.connect('event', (_cover, event) => this._handle(event));
    }

    /** @returns {boolean} false if the Shell cannot have the input now; then nothing has changed */
    begin() {
        Main.uiGroup.add_child(this._cover);
        // Like an open menu, so volume keys and locking the screen still work.
        this._grab = Main.pushModal(this._cover, {actionMode: Shell.ActionMode.POPUP});
        // A password prompt or the lock screen takes the input over: give up.
        this._revokedId = this._grab.connect('notify::revoked', () => this._finish(null));
        // Only GNOME 46 can refuse: in an X11 session, while another program holds the input.
        if (Clutter.GrabState && this._grab.get_seat_state() !== Clutter.GrabState.ALL) {
            this.destroy();
            return false;
        }
        this._moveTo(this._wolf);
        this._showHint();
        return true;
    }

    _showHint() {
        const {x, y, width, height} = this.area;
        const margin = HINT_MARGIN * this._scale;
        const hint = text(HINT, 'mitoshi-move-hint');
        this._cover.add_child(hint);
        hint.width = Math.min(hint.get_preferred_width(-1)[1], width - 2 * margin);
        // Across from the wolf, not on him.
        const wolfIsLow = this._wolf.y + this._wolf.height / 2 > y + height / 2;
        hint.set_position(x + Math.round((width - hint.width) / 2),
            wolfIsLow ? y + margin : y + height - margin - hint.height);
    }

    _moveTo(point) {
        this._position = wolfPositionAt(point, this.area, this._wolf.width);
        const {x, y} = wolfPlace(this._position, this.area, this._wolf.width);
        this._wolf.set_position(x, y);
        this._frame.set_position(x, y);
    }

    _handle(event) {
        switch (event.type()) {
        case Clutter.EventType.BUTTON_PRESS:
        case Clutter.EventType.TOUCH_BEGIN:
            this._press(event);
            break;
        case Clutter.EventType.MOTION:
        case Clutter.EventType.TOUCH_UPDATE:
            this._drag(event);
            break;
        case Clutter.EventType.BUTTON_RELEASE:
        case Clutter.EventType.TOUCH_END:
            this._release(event);
            break;
        case Clutter.EventType.TOUCH_CANCEL:
            if (this._held?.slot === slotOf(event))
                this._finish(null);
            break;
        case Clutter.EventType.KEY_PRESS:
            this._key(event);
            break;
        }
        return Clutter.EVENT_STOP;
    }

    _isOver(x, y) {
        const {_wolf: wolf} = this;
        return x >= wolf.x && x < wolf.x + wolf.width && y >= wolf.y && y < wolf.y + wolf.height;
    }

    _press(event) {
        // Another button or finger while one already holds him.
        if (this._held)
            return;
        const [x, y] = event.get_coords();
        if (!this._isOver(x, y))
            this._finish(null);
        else if (event.type() === Clutter.EventType.TOUCH_BEGIN || event.get_button() === Clutter.BUTTON_PRIMARY)
            this._held = {slot: slotOf(event), x, y, wolfX: this._wolf.x, wolfY: this._wolf.y, moved: false};
    }

    _drag(event) {
        const [x, y] = event.get_coords();
        const held = this._held;
        if (held?.slot !== slotOf(event)) {
            this._showCursor(this._isOver(x, y));
            return;
        }
        // A click that shakes a little is not a drag.
        const distance = Math.hypot(x - held.x, y - held.y);
        held.moved ||= distance > St.Settings.get().drag_threshold * this._scale;
        if (held.moved)
            this._moveTo({x: held.wolfX + x - held.x, y: held.wolfY + y - held.y});
    }

    _release(event) {
        const held = this._held;
        if (held?.slot !== slotOf(event) ||
            event.type() === Clutter.EventType.BUTTON_RELEASE && event.get_button() !== Clutter.BUTTON_PRIMARY)
            return;
        this._held = null;
        // After a plain click he stays ready.
        if (held.moved)
            this._finish(this._position);
    }

    _key(event) {
        const symbol = event.get_key_symbol();
        if (symbol === Clutter.KEY_Escape) {
            this._finish(null);
        } else if (this._held) {
            return;
        } else if (ARROWS.has(symbol)) {
            const [across, down] = ARROWS.get(symbol);
            const step = KEY_STEP * this._scale;
            this._moveTo({x: this._wolf.x + across * step, y: this._wolf.y + down * step});
        } else if (KEEP_KEYS.includes(symbol) && !(event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)) {
            // Not when repeated: Enter may still be down from choosing the menu item.
            this._finish(this._position);
        }
    }

    // GNOME 50 gives each actor its cursor; GNOME 46 has one for the whole display.
    _showCursor(movable) {
        if (Clutter.CursorType)
            this._cover.set_cursor_type(movable ? Clutter.CursorType.MOVE : Clutter.CursorType.DEFAULT);
        else
            global.display.set_cursor(movable ? Meta.Cursor.MOVE_OR_RESIZE_WINDOW : Meta.Cursor.DEFAULT);
    }

    _finish(position) {
        this.destroy();
        this._done(position);
    }

    /** Gives the input back. Does not call `done`. */
    destroy() {
        this._grab.disconnect(this._revokedId);
        this._showCursor(false);
        Main.popModal(this._grab);
        this._cover.destroy();
    }
}
