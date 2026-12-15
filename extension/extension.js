/* global global */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {loadBackgroundScans} from './engine/adapters/config.js';
import {initialMood, nextMood} from './monitor/mood.js';
import {Power} from './monitor/power.js';
import {systemMeters} from './monitor/sources.js';
import {BackgroundScans} from './panel/background.js';
import {panelEngine} from './panel/engine.js';
import {ScanStore} from './panel/scan-store.js';
import {Scanner} from './panel/scanner.js';
import {Notices} from './ui/notices.js';
import {Panel} from './ui/panel.js';
import {Wolf} from './wolf/wolf.js';

const READING_SECONDS = 5;

// The top-bar icon for each pose; the others use the plain one.
const POSE_ICONS = {guard: 'mitoshi-guard', howl: 'mitoshi-howl', patrol: 'mitoshi-patrol'};

export default class MitoshiCleanerExtension extends Extension {
    enable() {
        const icon = name => new Gio.FileIcon({
            file: Gio.File.new_for_path(GLib.build_filenamev([this.path, 'icons', `${name}-symbolic.svg`])),
        });
        this._icon = icon;

        this._wolf = new Wolf(this.path);
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name);
        this._panelIcon = new St.Icon({gicon: icon('mitoshi'), style_class: 'system-status-icon'});
        this._indicator.add_child(this._panelIcon);

        // A pose the panel asks for while cleaning, over the one the readings give.
        this._override = null;
        this._mood = initialMood;
        const engine = panelEngine(GLib.build_filenamev([this.path, 'engine', 'main.js']));
        this._scanner = new Scanner({engine, store: new ScanStore()});
        this._panel = new Panel({
            menu: this._indicator.menu,
            extensionPath: this.path,
            engine,
            scanner: this._scanner,
            openPreferences: () => this.openPreferences(),
            setPose: pose => {
                this._override = pose;
                this._showPose();
            },
        });
        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const toggle = new PopupMenu.PopupSwitchMenuItem('Show Mitoshi', true);
        toggle.connect('toggled', (_item, visible) => {
            this._wolf.actor.visible = visible;
        });
        this._indicator.menu.addMenuItem(toggle);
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

        this._meters = systemMeters([...new Set([GLib.get_home_dir(), '/'])]);
        this._notices = new Notices({
            icon: icon('mitoshi-howl'),
            cleanableBytes: () => {
                const advice = this._scanner.advice;
                return advice.failure === null ? advice.cleanableBytes : 0;
            },
        });
        this._power = new Power();
        this._background = new BackgroundScans({
            scanner: this._scanner,
            busy: () => this._panel.busy,
            enabled: () => {
                // Nothing runs unasked while the settings cannot be read. The
                // panel's own scan and the preferences say what is wrong.
                try {
                    return loadBackgroundScans();
                } catch {
                    return false;
                }
            },
            power: this._power,
        });
        this._read();
        this._readingId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, READING_SECONDS, () => {
            this._read();
            return GLib.SOURCE_CONTINUE;
        });
    }

    async _read() {
        const meters = this._meters;
        const reading = await meters.read();
        if (!reading || meters !== this._meters)
            return;
        const previous = this._mood.pose;
        this._mood = nextMood(this._mood, reading);
        this._showPose();
        this._panel.update(reading, this._mood);
        this._notices.consider(previous, this._mood, reading);
    }

    _showPose() {
        const pose = this._override ?? this._mood.pose;
        this._wolf.setPose(pose);
        this._panelIcon.gicon = this._icon(POSE_ICONS[pose] ?? 'mitoshi');
    }

    disable() {
        if (this._readingId)
            GLib.Source.remove(this._readingId);
        this._readingId = 0;
        if (this._workAreaId)
            global.display.disconnect(this._workAreaId);
        this._workAreaId = 0;
        this._background?.destroy();
        this._background = null;
        this._power?.destroy();
        this._power = null;
        this._notices?.destroy();
        this._notices = null;
        this._panel?.destroy();
        this._panel = null;
        // Stops a scan; a cleanup that has started is left to finish.
        this._scanner?.destroy();
        this._scanner = null;
        this._wolf?.destroy();
        this._wolf = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._meters?.destroy();
        this._meters = null;
        this._mood = null;
        this._override = null;
        this._icon = null;
        this._panelIcon = null;
    }
}
