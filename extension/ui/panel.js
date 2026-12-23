import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {CheckBox} from 'resource:///org/gnome/shell/ui/checkBox.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Kind} from '../engine/domain/finding.js';
import {asksPassword, checkedText, Cleaning, overviewCopy, riskOf, RISKS, selectable, sentence, setupOf, toneOf}
    from '../panel/advice.js';
import {wallClock as now} from '../panel/scanner.js';
import {explainButton} from './explanation.js';
import {button, column, portrait, row, text, track} from './widgets.js';

// A scan this recent is reused when the panel opens again.
const FRESH_SECONDS = 5 * 60;
const PROGRAMS_REFRESH_SECONDS = 3;
const PROGRAMS_SHOWN = 3;
// How long the wolf plays after a cleanup, unless the result is closed sooner.
const PLAY_SECONDS = 60;

const size = bytes => GLib.format_size(bytes);
const percent = value => value < 10 && value > 0 ? `${value.toFixed(1)}%` : `${Math.round(value)}%`;

/**
 * Mitoshi's panel, in the top-bar menu: readings, the advice from a scan, a
 * confirmation listing exactly what goes, then progress and the result.
 * Scans and cleanups run in the engine, so the desktop never waits for them.
 * The scanner, which the background scans share, holds the advice.
 */
export class Panel {
    /**
     * @param {object} options
     * @param {PopupMenu.PopupMenu} options.menu
     * @param {object} options.engine
     * @param {string} options.extensionPath
     * @param {import('../panel/scanner.js').Scanner} options.scanner
     * @param {() => void} options.openPreferences
     * @param {(pose: string|null) => void} options.setPose a pose that overrides
     *     the readings, or null to follow them again
     */
    constructor({menu, extensionPath, engine, scanner, openPreferences, setPose}) {
        this._menu = menu;
        this._path = extensionPath;
        this._engine = engine;
        this._openPreferences = openPreferences;
        this._setPose = setPose;
        this._scanner = scanner;
        this._screen = 'overview';
        this._readings = 0;
        this._reading = null;
        this._mood = {pose: 'watch', reasons: []};
        this._programs = null;
        this._programsTimer = 0;
        this._cleaning = null;
        this._result = null;
        this._playTimer = 0;

        this.actor = column({style_class: 'mitoshi-panel'});
        this._section = new PopupMenu.PopupMenuSection();
        this._section.actor.add_child(this.actor);
        menu.addMenuItem(this._section);

        this._buildOverview();
        this._screenBox = column({style_class: 'mitoshi-screen', visible: false});
        this.actor.add_child(this._screenBox);

        this._openId = menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._opened();
            else {
                this._stopPrograms();
                // Discard previews and cancel pending explanations when the menu closes.
                if (this._screen === 'advice')
                    this._screenBox.destroy_all_children();
            }
        });
        scanner.watch(() => this._changed());
    }

    get _advice() {
        return this._scanner.advice;
    }

    /** Whether the panel is open or cleaning: no time for a background scan. */
    get busy() {
        return this._menu.isOpen || Boolean(this._cleaning);
    }

    // ----- Overview: built once and updated in place, so focus stays put -----

    _buildOverview() {
        this._overview = column({style_class: 'mitoshi-screen'});
        this._hero = row({style_class: 'mitoshi-hero'});
        this._heroPose = null;
        this._heroText = column({y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        this._title = text('', 'mitoshi-title');
        this._sentence = text('', 'mitoshi-copy');
        this._heroText.add_child(this._title);
        this._heroText.add_child(this._sentence);
        this._hero.add_child(this._heroText);
        this._overview.add_child(this._hero);

        const meters = column({style_class: 'mitoshi-card'});
        this._meters = [['Processor', 'cpu'], ['Memory', 'memory'], ['Disk', 'disk']].map(([name, reason]) => {
            const box = column({style_class: 'mitoshi-meter'});
            const line = row();
            line.add_child(new St.Label({text: name, style_class: 'mitoshi-name', x_expand: true}));
            const value = new St.Label({text: 'Measuring…', style_class: 'mitoshi-value'});
            line.add_child(value);
            box.add_child(line);
            const bar = track(null);
            box.add_child(bar.actor);
            meters.add_child(box);
            return {name, reason, box, value, bar};
        });
        this._overview.add_child(meters);

        const programs = column({style_class: 'mitoshi-card'});
        const list = title => {
            programs.add_child(new St.Label({text: title, style_class: 'mitoshi-section-title'}));
            return Array.from({length: PROGRAMS_SHOWN}, () => {
                const line = row();
                const name = new St.Label({x_expand: true, style_class: 'mitoshi-copy'});
                const value = new St.Label({style_class: 'mitoshi-value'});
                line.add_child(name);
                line.add_child(value);
                programs.add_child(line);
                return {line, name, value};
            });
        };
        this._busiest = list('Using the most processor');
        this._largest = list('Using the most memory');
        this._showPrograms(null);
        this._overview.add_child(programs);

        this._folderHint = row({style_class: 'mitoshi-footer', visible: false});
        this._folderHint.add_child(text('Choose your project folders to check worktrees and build folders.',
            'mitoshi-copy', {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
        this._folderHint.add_child(button('Choose folders', () => this._choosePreferences()));
        this._overview.add_child(this._folderHint);

        const footer = row({style_class: 'mitoshi-footer'});
        this._checked = new St.Label({text: '', style_class: 'mitoshi-muted', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        footer.add_child(this._checked);
        footer.add_child(button('Review advice', () => this._show('advice'), {kind: 'primary'}));
        this._overview.add_child(footer);
        this.actor.add_child(this._overview);
    }

    /** The latest reading and mood, every few seconds. */
    update(reading, mood) {
        this._readings++;
        this._reading = reading;
        this._mood = mood;
        this._refreshOverview();
    }

    _refreshOverview() {
        const reading = this._reading;
        const pose = this._mood.pose;
        if (this._heroPose !== pose) {
            this._heroImage?.destroy();
            this._heroImage = portrait(this._path, pose);
            this._hero.insert_child_at_index(this._heroImage, 0);
            this._heroPose = pose;
        }
        const {title, sentence} = overviewCopy({
            mood: this._mood,
            advice: this._advice,
            diskFree: reading?.disk ? size(reading.disk.freeBytes) : null,
            size,
        });
        this._title.text = title;
        this._sentence.text = sentence;

        if (reading) {
            const [cpu, memory, disk] = this._meters;
            this._meter(cpu, reading.cpu, reading.cpu === null ? null : percent(reading.cpu));
            this._meter(memory, reading.memory && 100 - reading.memoryAvailable, reading.memory &&
                `${size(reading.memory.totalBytes - reading.memory.availableBytes)} of ${size(reading.memory.totalBytes)}`);
            this._meter(disk, reading.disk?.usedPercent ?? null, reading.disk &&
                `${size(reading.disk.usedBytes)} of ${size(reading.disk.usedBytes + reading.disk.freeBytes)}`);
        }
        this._checked.text = checkedText(this._advice, now());
        this._folderHint.visible = this._advice.needsFolders;
    }

    _meter(meter, value, description) {
        // The processor needs two readings to measure.
        meter.value.text = description ?? (this._readings > 1 ? 'Unknown' : 'Measuring…');
        meter.bar.tone(toneOf(this._mood, meter.reason));
        meter.bar.set(value === null ? null : value / 100);
        meter.box.accessible_name = `${meter.name} ${description ?? 'unknown'}`;
    }

    _showPrograms(programs, problem = null) {
        const fill = (lines, entries, value) => lines.forEach((line, index) => {
            line.line.visible = index === 0 || Boolean(entries?.[index]);
            if (entries?.[index]) {
                line.name.text = entries[index].name;
                line.value.text = value(entries[index]);
            } else if (index === 0) {
                line.name.text = entries ? 'None' : problem ?? 'Measuring…';
                line.value.text = '';
            }
        });
        fill(this._busiest, programs?.cpu ?? null, entry => percent(entry.percent));
        fill(this._largest, programs?.memory ?? null, entry => size(entry.bytes));
    }

    _measurePrograms() {
        this._stopPrograms();
        const measuring = this._engine.programs();
        this._programs = measuring;
        measuring.result.then(programs => {
            if (this._programs !== measuring)
                return;
            this._programs = null;
            this._showPrograms(programs);
            this._programsTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PROGRAMS_REFRESH_SECONDS, () => {
                this._programsTimer = 0;
                this._measurePrograms();
                return GLib.SOURCE_REMOVE;
            });
        }, error => {
            if (this._programs !== measuring)
                return;
            this._programs = null;
            this._showPrograms(null, 'Programs could not be read');
            logError(error, 'Mitoshi could not list programs');
        });
    }

    _stopPrograms() {
        if (this._programsTimer)
            GLib.Source.remove(this._programsTimer);
        this._programsTimer = 0;
        this._programs?.stop();
        this._programs = null;
    }

    // ----- Opening, scanning and moving between screens -----

    _opened() {
        if (this._screen === 'confirm')
            this._screen = 'advice';
        if (!['cleaning', 'result'].includes(this._screen))
            this._show(this._screen === 'advice' ? 'advice' : 'overview');
        const {finishedAt} = this._advice;
        const age = now() - finishedAt;
        const fresh = finishedAt !== null && age >= 0 && age <= FRESH_SECONDS;
        if (!this._scanner.scanning && !this._cleaning && !fresh)
            this._scanner.scan();
        this._measurePrograms();
        this._refreshOverview();
    }

    _changed() {
        this._refreshOverview();
        if (this._screen !== 'advice' || !this._menu.isOpen)
            return;
        const scrolled = this._adjustment()?.value ?? 0;
        this._show('advice');
        this._adjustment()?.set_value(scrolled);
    }

    _adjustment() {
        return this._screenBox.get_children().find(child => child instanceof St.ScrollView)?.vadjustment;
    }

    _choosePreferences() {
        this._menu.close();
        this._openPreferences();
    }

    _show(screen) {
        this._screen = screen;
        this._overview.visible = screen === 'overview';
        this._screenBox.visible = screen !== 'overview';
        this._screenBox.destroy_all_children();
        if (screen === 'overview')
            this._refreshOverview();
        else
            this[`_${screen}Screen`](this._screenBox);
    }

    _heading(box, title, sentence, pose = null) {
        const hero = row({style_class: 'mitoshi-hero'});
        if (pose)
            hero.add_child(portrait(this._path, pose));
        const words = column({y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        words.add_child(text(title, 'mitoshi-title'));
        words.add_child(text(sentence, 'mitoshi-copy'));
        hero.add_child(words);
        box.add_child(hero);
    }

    _scrolling(box) {
        const list = column({style_class: 'mitoshi-list'});
        const scroll = new St.ScrollView({
            style_class: 'mitoshi-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
        });
        scroll.child = list;
        box.add_child(scroll);
        return list;
    }

    // ----- Advice -----

    _adviceScreen(box) {
        const advice = this._advice;
        if (advice.failure !== null) {
            this._heading(box, 'Couldn’t check for files to clean',
                `${sentence(advice.failure)} No files were changed.`, 'watch');
            const footer = row({style_class: 'mitoshi-footer'});
            footer.add_child(button('Back', () => this._show('overview')));
            footer.add_child(new St.Widget({x_expand: true}));
            footer.add_child(button('Try again', () => this._scanner.scan(), {kind: 'primary'}));
            box.add_child(footer);
            return;
        }
        if (advice.empty) {
            this._heading(box, 'Nothing to clean',
                'Your project folders are tidy. Check again after your next build.', 'rest');
            const footer = row({style_class: 'mitoshi-footer'});
            footer.add_child(button('Back', () => this._show('overview')));
            box.add_child(footer);
            return;
        }

        const header = row();
        const words = column({x_expand: true});
        words.add_child(text('Review cleanup', 'mitoshi-title'));
        const start = advice.preselect ? 'Permanent items start unchecked.' : 'Every item starts unchecked.';
        words.add_child(text(advice.scanning ? checkedText(advice, now()) : start, 'mitoshi-muted'));
        header.add_child(words);
        header.add_child(button('Check again', () => this._scanner.scan(), {sensitive: !advice.scanning}));
        box.add_child(header);

        if (advice.needsFolders) {
            const hint = row({style_class: 'mitoshi-footer'});
            hint.add_child(text('Choose your project folders to check worktrees and build folders.',
                'mitoshi-copy', {x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
            hint.add_child(button('Choose folders', () => this._choosePreferences()));
            box.add_child(hint);
        }

        const list = this._scrolling(box);
        for (const {check, title, findings} of advice.sections) {
            const total = findings.filter(selectable).reduce((sum, finding) => sum + finding.sizeBytes, 0);
            list.add_child(new St.Label({
                text: total > 0 ? `${title} · ${size(total)} can be freed` : title,
                style_class: 'mitoshi-section-title',
            }));
            for (const finding of findings)
                list.add_child(this._adviceRow(finding, check));
            const setup = setupOf(findings);
            if (setup)
                list.add_child(this._setupNote(setup));
        }
        for (const {cleaner, message} of advice.problems)
            list.add_child(text(`Couldn’t fully check ${cleaner}: ${message}`, 'mitoshi-problem'));
        if (advice.scanning && advice.findings.length === 0)
            list.add_child(text('Looking for files you can clean…', 'mitoshi-muted'));

        const footer = row({style_class: 'mitoshi-footer'});
        this._selected = new St.Label({style_class: 'mitoshi-name', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        footer.add_child(button('Back', () => this._show('overview')));
        footer.add_child(this._selected);
        this._submit = button('Submit', () => this._show('confirm'), {kind: 'primary'});
        footer.add_child(this._submit);
        box.add_child(footer);
        this._selectionChanged();
    }

    _selectionChanged() {
        const count = this._advice.selection.length;
        this._selected.text = count === 0 ? 'Nothing selected' : `${size(this._advice.selectedBytes)} selected`;
        this._submit.reactive = count > 0;
        if (count > 0)
            this._submit.remove_style_pseudo_class('insensitive');
        else
            this._submit.add_style_pseudo_class('insensitive');
    }

    _adviceRow(finding, check) {
        const item = column({style_class: 'mitoshi-item'});
        const top = row();
        if (selectable(finding)) {
            const check = new CheckBox(finding.label);
            check.x_expand = true;
            check.checked = this._advice.isSelected(finding);
            check.connect('notify::checked', () => {
                this._advice.choose(finding, check.checked);
                this._selectionChanged();
            });
            top.add_child(check);
        } else {
            top.add_child(text(finding.label, 'mitoshi-name', {x_expand: true}));
        }
        top.add_child(new St.Label({text: size(finding.sizeBytes), style_class: 'mitoshi-value'}));
        item.add_child(top);
        item.add_child(text(finding.effect, 'mitoshi-muted'));
        if (finding.blockers.length > 0)
            item.add_child(text(`Locked · ${finding.blockers.join(', ')}`, 'mitoshi-locked'));
        if (finding.details?.untouched)
            item.add_child(text('No commit or change for 30 days or more', 'mitoshi-muted'));
        if (finding.details?.needsPassword && finding.blockers.length === 0)
            item.add_child(text('Asks for your password', 'mitoshi-muted'));

        const risk = riskOf(finding, check);
        const bottom = row();
        const tag = row({style_class: `mitoshi-tag mitoshi-tag-${risk}`,
            x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        tag.add_child(new St.Icon({icon_name: RISKS[risk].icon}));
        tag.add_child(new St.Label({text: RISKS[risk].label, y_align: Clutter.ActorAlign.CENTER}));
        bottom.add_child(tag);
        if (risk === 'manual' && finding.details?.path)
            bottom.add_child(button('Open folder', () => this._openFolder(finding.details.path)));
        item.add_child(bottom);
        bottom.add_child(explainButton(item, finding, check, () => this._choosePreferences()));
        return item;
    }

    // How to get the helper that system files need, as the design shows it.
    _setupNote(url) {
        const note = column({style_class: 'mitoshi-note'});
        note.add_child(text('Set up the optional helper', 'mitoshi-name'));
        note.add_child(text('Get the helper’s .deb from Mitoshi’s GitHub Releases and open it in App Center. ' +
            'Then check again. Each system cleanup asks for your password.', 'mitoshi-copy'));
        const actions = row();
        actions.add_child(new St.Widget({x_expand: true}));
        actions.add_child(button('Get the helper', () => this._openUri(url)));
        note.add_child(actions);
        return note;
    }

    _openFolder(path) {
        this._openUri(GLib.filename_to_uri(path, null));
    }

    _openUri(uri) {
        this._menu.close();
        Gio.AppInfo.launch_default_for_uri_async(uri, null, null, (_source, answer) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(answer);
            } catch (error) {
                logError(error, `Mitoshi could not open ${uri}`);
            }
        });
    }

    // ----- Confirmation, cleaning and the result -----

    _confirmScreen(box) {
        const selection = this._advice.selection;
        const permanent = selection.some(finding => finding.kind === Kind.PERMANENT);
        box.add_child(text('Confirm removal', 'mitoshi-title'));
        box.add_child(text('Only the items below will be removed. Each is checked again first.', 'mitoshi-copy'));
        const list = this._scrolling(box);
        for (const finding of selection) {
            const item = column({style_class: 'mitoshi-item'});
            const top = row();
            top.add_child(text(finding.label, 'mitoshi-name', {x_expand: true}));
            top.add_child(new St.Label({text: size(finding.sizeBytes), style_class: 'mitoshi-value'}));
            item.add_child(top);
            item.add_child(text(finding.effect, 'mitoshi-muted'));
            const ignored = finding.details?.ignored ?? [];
            if (ignored.length > 0) {
                item.add_child(text('Ignored files and folders that go with it:', 'mitoshi-name'));
                item.add_child(text(ignored.join('\n'), 'mitoshi-files'));
            }
            list.add_child(item);
        }
        if (permanent) {
            const note = column({style_class: 'mitoshi-note'});
            note.add_child(text('Permanent removal', 'mitoshi-warning'));
            note.add_child(text('Items marked permanent cannot be brought back, by Git or by Mitoshi.', 'mitoshi-copy'));
            box.add_child(note);
        }
        if (asksPassword(selection))
            box.add_child(text('System files need an administrator’s password. It is asked for once.', 'mitoshi-copy'));
        const footer = row({style_class: 'mitoshi-footer'});
        footer.add_child(button('Back', () => this._show('advice')));
        footer.add_child(new St.Widget({x_expand: true}));
        footer.add_child(button(`Remove ${size(this._advice.selectedBytes)}`, () => this._clean(selection),
            {kind: permanent ? 'danger' : 'primary', sensitive: selection.length > 0}));
        box.add_child(footer);
    }

    _clean(selection) {
        const cleaning = new Cleaning(selection);
        this._cleaning = cleaning;
        // Forgotten now, not when the cleanup ends: the screen may be locked before
        // that, and unlocking would bring back items that are gone.
        this._scanner.forget();
        this._setPose('patrol');
        this._show('cleaning');
        const running = this._engine.clean(selection.map(({id}) => id),
            line => {
                cleaning.add(line);
                if (this._cleaning === cleaning)
                    this._progress();
            });
        running.done.then(() => null, error => error.message).then(failure => {
            // Turned off since: the engine finished on its own.
            if (this._cleaning !== cleaning)
                return;
            this._cleaning = null;
            this._result = {result: cleaning.result, failure};
            if (failure)
                this._setPose(null);
            else
                this._play();
            this._show('result');
        });
    }

    _play() {
        this._stopPlaying();
        this._setPose('play');
        this._playTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PLAY_SECONDS, () => {
            this._playTimer = 0;
            this._setPose(null);
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopPlaying() {
        if (this._playTimer)
            GLib.Source.remove(this._playTimer);
        this._playTimer = 0;
    }

    _cleaningScreen(box) {
        this._heading(box, 'Cleaning', this._cleaning.asksPassword
            ? 'Each item is checked again just before it is removed. Give your password when asked.'
            : 'Each item is checked again just before it is removed.', 'patrol');
        const card = column({style_class: 'mitoshi-card'});
        this._status = text('', 'mitoshi-copy');
        this._bar = track(0);
        card.add_child(this._status);
        card.add_child(this._bar.actor);
        box.add_child(card);
        this._progress();
    }

    _progress() {
        this._status.text = this._cleaning.status;
        this._bar.set(this._cleaning.fraction);
    }

    _resultScreen(box) {
        const {result, failure} = this._result;
        if (failure || !result) {
            this._heading(box, 'Cleaning stopped',
                `${sentence(failure ?? 'The engine stopped')} Some items may have been removed. Check again to see what is left.`,
                'watch');
        } else {
            this._heading(box, result.removed.length > 0 ? `${size(result.freedBytes)} freed` : 'Nothing was removed',
                'Cleanup finished.', 'play');
            const list = this._scrolling(box);
            for (const {label, freedBytes} of result.removed) {
                const line = row({style_class: 'mitoshi-item'});
                line.add_child(text(label, 'mitoshi-name', {x_expand: true}));
                line.add_child(new St.Label({text: size(freedBytes ?? 0), style_class: 'mitoshi-value'}));
                list.add_child(line);
            }
            for (const {label, reason, freedBytes} of result.skipped) {
                const item = column({style_class: 'mitoshi-item'});
                const top = row();
                top.add_child(text(label ?? 'An item', 'mitoshi-name', {x_expand: true}));
                top.add_child(new St.Label({text: 'Skipped', style_class: 'mitoshi-value'}));
                item.add_child(top);
                item.add_child(text(freedBytes > 0 ? `${sentence(reason)} ${size(freedBytes)} was freed before it stopped.`
                    : sentence(reason), 'mitoshi-muted'));
                list.add_child(item);
            }
            for (const {cleaner, message} of result.errors)
                list.add_child(text(`Couldn’t check ${cleaner} again: ${message}`, 'mitoshi-problem'));
        }
        const footer = row({style_class: 'mitoshi-footer'});
        footer.add_child(new St.Widget({x_expand: true}));
        footer.add_child(button('Done', () => this._done(), {kind: 'primary'}));
        box.add_child(footer);
    }

    _done() {
        this._stopPlaying();
        this._setPose(null);
        this._result = null;
        this._show('overview');
        this._scanner.scan();
    }

    destroy() {
        this._stopPrograms();
        this._stopPlaying();
        this._menu.disconnect(this._openId);
        // A cleanup that has started is left to finish: stopping it half way
        // could leave a worktree half removed.
        this._cleaning = null;
        this._section.destroy();
    }
}
