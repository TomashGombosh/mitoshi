import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {fronts, poses} from '../wolf/motion.js';

/** A box that stacks its children; GNOME 46 and 50 name the setting differently. */
export function column(props = {}) {
    const box = new St.BoxLayout(props);
    box.get_layout_manager().orientation = Clutter.Orientation.VERTICAL;
    return box;
}

export const row = (props = {}) => new St.BoxLayout(props);

/** Text that wraps instead of being cut off. */
export function text(value, styleClass = null, props = {}) {
    const label = new St.Label({text: value, style_class: styleClass, ...props});
    label.clutter_text.line_wrap = true;
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

/**
 * @param {string} value
 * @param {() => void} onClick
 * @param {object} [options]
 * @param {'primary'|'danger'|null} [options.kind]
 * @param {boolean} [options.sensitive]
 */
export function button(value, onClick, {kind = null, sensitive = true} = {}) {
    const control = new St.Button({
        label: value,
        style_class: `mitoshi-button${kind ? ` mitoshi-${kind}` : ''}`,
        can_focus: true,
        reactive: sensitive,
        y_align: Clutter.ActorAlign.CENTER,
    });
    if (!sensitive)
        control.add_style_pseudo_class('insensitive');
    control.connect('clicked', () => onClick());
    return control;
}

/** A 7 px bar filled to `fraction`, which can be changed later. */
export function track(fraction = 0) {
    const bar = new St.Widget({style_class: 'mitoshi-track', x_expand: true, layout_manager: new Clutter.BinLayout()});
    const fill = new St.Widget({style_class: 'mitoshi-fill', x_expand: true, y_expand: true});
    fill.set_pivot_point(0, 0.5);
    bar.add_child(fill);
    const set = value => {
        fill.scale_x = Math.max(0, Math.min(1, value ?? 0));
        fill.visible = value !== null;
    };
    set(fraction);
    const tone = name => {
        fill.style_class = name === 'normal' ? 'mitoshi-fill' : `mitoshi-fill mitoshi-fill-${name}`;
    };
    return {actor: bar, set, tone};
}

/** The wolf in a pose, still and small, from the same pictures the desktop wolf uses. */
export function portrait(extensionPath, pose, size = 96) {
    const stack = new St.Widget({layout_manager: new Clutter.BinLayout(), width: size, height: size});
    const parts = Object.hasOwn(poses, pose)
        ? ['base', 'ear-left', 'ear-right', 'eyes-open', ...fronts.includes(pose) ? ['front'] : []]
            .map(part => `mitoshi-${pose}-${part}`)
        : [`mitoshi-${pose}`];
    for (const part of parts) {
        const file = Gio.File.new_for_path(GLib.build_filenamev([extensionPath, 'wolf', `${part}.png`]));
        stack.add_child(new St.Icon({gicon: new Gio.FileIcon({file}), icon_size: size}));
    }
    return stack;
}
