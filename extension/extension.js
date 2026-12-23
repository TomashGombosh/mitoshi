/* global global */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {backgroundScans, preselect, readSettings, wolfPosition} from './engine/adapters/settings-file.js';
import {WOLF_POSITIONS, wolfPlace} from './engine/domain/settings.js';
import {initialMood, nextMood} from './monitor/mood.js';
import {Power} from './monitor/power.js';
import {SettingWatch} from './monitor/settings.js';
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
        this._wolf = new Wolf(this.path);
        this._indicator = new PanelMenu.Button(0.0, this.metadata.name);
        this._panelIcon = new St.Icon({gicon: this._icon('mitoshi'), style_class: 'system-status-icon'});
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

        // GNOME 46 needs this to let clicks through; GNOME 50 rejects the option.
        const clickThrough = Config.PACKAGE_VERSION.startsWith('46')
            ? {affectsInputRegion: false} : {};
        Main.layoutManager.addChrome(this._wolf.actor, clickThrough);
        this._workAreaId = global.display.connect('workareas-changed', () => this._placeWolf());
        this._wolfPosition = WOLF_POSITIONS[0];
        this._placeWolf();
        this._positionWatch = new SettingWatch({
            pick: wolfPosition,
            changed: position => {
                this._wolfPosition = position;
                this._placeWolf();
            },
        });

        // Nothing is ticked for the user while the settings cannot be read.
        this._preselectWatch = new SettingWatch({
            pick: preselect,
            changed: on => this._scanner.preselect(on),
            failed: () => this._scanner.preselect(false),
        });

        this._meters = systemMeters([...new Set([GLib.get_home_dir(), '/'])]);
        this._notices = new Notices({
            icon: this._icon('mitoshi-howl'),
            cleanableBytes: () => {
                const advice = this._scanner.advice;
                return advice.failure === null ? advice.cleanableBytes : 0;
            },
        });
        this._power = new Power();
        this._background = new BackgroundScans({
            scanner: this._scanner,
            busy: () => this._panel.busy,
            enabled: async cancellable => backgroundScans(await readSettings(cancellable)),
            power: this._power,
        });
        this._read();
        this._readingId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, READING_SECONDS, () => {
            this._read();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._readingId)
            GLib.Source.remove(this._readingId);
        this._readingId = 0;
        if (this._workAreaId)
            global.display.disconnect(this._workAreaId);
        this._workAreaId = 0;
        this._positionWatch?.destroy();
        this._positionWatch = null;
        this._preselectWatch?.destroy();
        this._preselectWatch = null;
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
        this._panelIcon?.destroy();
        this._panelIcon = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._meters?.destroy();
        this._meters = null;
        this._mood = null;
        this._override = null;
        this._wolfPosition = null;
    }

    _icon(name) {
        return new Gio.FileIcon({
            file: Gio.File.new_for_path(GLib.build_filenamev([this.path, 'icons', `${name}-symbolic.svg`])),
        });
    }

    _placeWolf() {
        const index = Main.layoutManager.primaryIndex;
        if (index < 0)
            return;
        const size = 256 * St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const {x, y} = wolfPlace(this._wolfPosition, Main.layoutManager.getWorkAreaForMonitor(index), size);
        this._wolf.actor.set_size(size, size);
        this._wolf.actor.set_position(x, y);
    }

    async _read() {
        // Null while another reading runs, and once the extension is turned off.
        const reading = await this._meters.read();
        if (!reading)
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
}
