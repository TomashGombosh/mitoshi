import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {fronts, ground, poses, startMotion, stills} from './motion.js';

const CANVAS = 512;

function schedule(ms, callback) {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        callback();
        return GLib.SOURCE_REMOVE;
    });
    return () => GLib.Source.remove(id);
}

export class Wolf {
    constructor(extensionPath) {
        this._dir = extensionPath;
        this.actor = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            reactive: false,
        });
        this.actor.set_pivot_point(0.5, ground);
        this._settings = St.Settings.get();
        this._settingsId = this._settings.connect('notify::enable-animations',
            () => this._sync());
        this.actor.connect('notify::mapped', () => this._sync());
        this.actor.connect('destroy', () => {
            this._settings.disconnect(this._settingsId);
            this._stop?.();
            this._stop = null;
        });
        this.setPose('watch');
    }

    /** @param {string} pose watch, rest, guard, howl, patrol or play */
    setPose(pose) {
        if (this.pose === pose)
            return;
        if (!Object.hasOwn(poses, pose) && !stills.includes(pose))
            throw new Error(`Unsupported wolf pose: ${pose}`);
        this._stop?.();
        this._stop = null;
        this.actor.destroy_all_children();
        this.pose = pose;
        this._ears = {};
        this._open = this._closed = null;

        const layer = name => {
            const path = GLib.build_filenamev([this._dir, 'wolf', `${name}.png`]);
            const icon = new St.Icon({
                gicon: new Gio.FileIcon({file: Gio.File.new_for_path(path)}),
                icon_size: 256,
            });
            this.actor.add_child(icon);
            return icon;
        };

        if (stills.includes(pose)) {
            layer(`mitoshi-${pose}`);
            this._sync();
            return;
        }
        layer(`mitoshi-${pose}-base`);
        for (const [side, [x, y]] of Object.entries(poses[pose])) {
            const ear = layer(`mitoshi-${pose}-ear-${side}`);
            ear.set_pivot_point(x / CANVAS, y / CANVAS);
            this._ears[side] = ear;
        }
        this._open = layer(`mitoshi-${pose}-eyes-open`);
        this._closed = layer(`mitoshi-${pose}-eyes-closed`);
        if (fronts.includes(pose))
            layer(`mitoshi-${pose}-front`);
        this.closeEyes(false);
        this._sync();
    }

    _sync() {
        const moves = Object.hasOwn(poses, this.pose);
        if (moves && this.actor.mapped && this._settings.enable_animations)
            this._stop ??= startMotion(this, schedule);
        else {
            this._stop?.();
            this._stop = null;
        }
    }

    breathe(scale, duration) {
        this.actor.ease({scale_y: scale, duration, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE});
    }

    turn(side, angle, duration) {
        this._ears[side].ease({
            rotation_angle_z: angle, duration, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    closeEyes(closed) {
        if (this._open) {
            this._open.opacity = closed ? 0 : 255;
            this._closed.opacity = closed ? 255 : 0;
        }
    }

    reset() {
        this.actor.remove_transition('scale-y');
        this.actor.scale_y = 1;
        for (const ear of Object.values(this._ears)) {
            ear.remove_transition('rotation-angle-z');
            ear.rotation_angle_z = 0;
        }
        this.closeEyes(false);
    }

    destroy() {
        this._stop?.();
        this._stop = null;
        this.actor.destroy();
    }
}
