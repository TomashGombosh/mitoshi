/* global global */

import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Wolf} from './wolf/wolf.js';

export default class MitoshiCleanerExtension extends Extension {
    enable() {
        this._wolf = new Wolf(this.path);
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name);
        this._indicator.add_child(new St.Icon({
            icon_name: 'face-smile-symbolic',
            style_class: 'system-status-icon',
        }));

        // Manual preview until the resource monitor can drive setMood().
        const toggle = new PopupMenu.PopupSwitchMenuItem('Show Mitoshi', true);
        toggle.connect('toggled', (_item, visible) => {
            this._wolf.actor.visible = visible;
        });
        this._indicator.menu.addMenuItem(toggle);
        this._indicator.menu.addAction('Preview sleeping', () => this._wolf.setMood('sleeping'));
        this._indicator.menu.addAction('Preview alert', () => this._wolf.setMood('alert'));
        this._indicator.menu.addAction('Preferences', () => this.openPreferences());
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        const place = () => {
            const index = Main.layoutManager.primaryIndex;
            if (index < 0)
                return;
            const area = Main.layoutManager.getWorkAreaForMonitor(index);
            const size = 256 * St.ThemeContext.get_for_stage(global.stage).scale_factor;
            this._wolf.actor.set_size(size, size);
            this._wolf.actor.set_position(area.x + Math.max(0, area.width - size),
                area.y + Math.max(0, area.height - size));
        };
        // GNOME 46 needs this to let clicks through; GNOME 50 rejects the option.
        const clickThrough = Config.PACKAGE_VERSION.startsWith('46')
            ? {affectsInputRegion: false} : {};
        Main.layoutManager.addChrome(this._wolf.actor, clickThrough);
        this._workAreaId = global.display.connect('workareas-changed', place);
        place();
    }

    disable() {
        if (this._workAreaId)
            global.display.disconnect(this._workAreaId);
        this._workAreaId = 0;
        this._wolf?.destroy();
        this._wolf = null;
        this._indicator?.destroy();
        this._indicator = null;
    }
}
