import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {busiestPrograms} from '../monitor/programs.js';

const REFRESH_SECONDS = 3;
const SHOWN = 5;

const REASONS = {
    guard: {disk: 'Disk filling up', memory: 'Memory running low', cpu: 'Processor busy for 5 minutes'},
    howl: {disk: 'Disk nearly full', memory: 'Memory nearly full'},
};

const percent = value => value < 10 && value > 0 ? `${value.toFixed(1)}%` : `${Math.round(value)}%`;
const size = bytes => GLib.format_size(bytes);

/** A line with a name and a value. It shows readings only; it cannot be clicked. */
class Row {
    constructor(section, {warning = false} = {}) {
        this.item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        this._name = new St.Label({
            x_expand: true, y_align: Clutter.ActorAlign.CENTER, style: warning ? 'font-weight: bold' : null,
        });
        this._value = new St.Label({y_align: Clutter.ActorAlign.CENTER, style: 'padding-left: 18px'});
        this.item.add_child(this._name);
        this.item.add_child(this._value);
        section.addMenuItem(this.item);
    }

    show(name, value = '') {
        this._name.text = name;
        this._value.text = value;
        this.item.visible = true;
    }

    hide() {
        this.item.visible = false;
    }
}

/**
 * The readings, and the programs using the most processor and memory, at the
 * top of Mitoshi's menu. Programs are measured only while the menu is open.
 * Nothing here closes a program.
 */
export class StatusMenu {
    /**
     * @param {PopupMenu.PopupMenu} menu
     * @param {string} engine path of the engine's main.js
     */
    constructor(menu, engine) {
        this._engine = engine;
        this._readings = 0;

        this._meters = new PopupMenu.PopupMenuSection();
        this._reasons = new Row(this._meters, {warning: true});
        this._reasons.hide();
        this._cpu = new Row(this._meters);
        this._memory = new Row(this._meters);
        this._disk = new Row(this._meters);
        menu.addMenuItem(this._meters);

        const list = title => {
            const section = new PopupMenu.PopupMenuSection();
            section.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(title));
            const rows = Array.from({length: SHOWN}, () => new Row(section));
            menu.addMenuItem(section);
            return rows;
        };
        this._busiest = list('Using the most processor');
        this._largest = list('Using the most memory');
        this._showPrograms(null);

        this._menu = menu;
        this._openId = menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._measure();
            else
                this._stopMeasuring();
        });
    }

    /** Shows the latest reading and why the wolf is raised, if he is. */
    update(reading, mood) {
        this._readings++;
        const unknown = this._readings === 1 ? 'Measuring…' : 'Unknown';
        const reasons = mood.reasons.map(reason => REASONS[mood.pose]?.[reason]).filter(Boolean);
        if (reasons.length > 0)
            this._reasons.show(reasons.join(' · '));
        else
            this._reasons.hide();

        this._cpu.show('Processor', reading.cpu === null ? unknown : percent(reading.cpu));
        this._memory.show('Memory', reading.memory === null ? 'Unknown'
            : `${percent(100 - reading.memoryAvailable)} used, ${size(reading.memory.availableBytes)} free`);
        this._disk.show('Disk', reading.disk === null ? 'Unknown'
            : `${percent(reading.disk.usedPercent)} used, ${size(reading.disk.freeBytes)} free`);
    }

    _showPrograms(programs, problem = null) {
        const fill = (rows, entries, value) => rows.forEach((row, index) => {
            if (index === 0 && entries === null)
                row.show(problem ?? 'Measuring…');
            else if (entries?.[index])
                row.show(entries[index].name, value(entries[index]));
            else
                row.hide();
        });
        fill(this._busiest, programs?.cpu ?? null, entry => percent(entry.percent));
        fill(this._largest, programs?.memory ?? null, entry => size(entry.bytes));
    }

    _measure() {
        this._stopMeasuring();
        const measuring = busiestPrograms(this._engine);
        this._measuring = measuring;
        measuring.result.then(programs => {
            if (this._measuring !== measuring)
                return;
            this._measuring = null;
            this._showPrograms(programs);
            this._next = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_SECONDS, () => {
                this._next = 0;
                this._measure();
                return GLib.SOURCE_REMOVE;
            });
        }, error => {
            if (this._measuring !== measuring)
                return;
            this._measuring = null;
            this._showPrograms(null, 'Programs could not be read');
            logError(error, 'Mitoshi could not list programs');
        });
    }

    _stopMeasuring() {
        if (this._next)
            GLib.Source.remove(this._next);
        this._next = 0;
        this._measuring?.stop();
        this._measuring = null;
    }

    destroy() {
        this._stopMeasuring();
        this._menu.disconnect(this._openId);
    }
}
