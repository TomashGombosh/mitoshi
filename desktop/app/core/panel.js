import {Cleaning} from '../../../extension/panel/advice.js';
import {wallClock} from '../../../extension/panel/scanner.js';
import './log.js';
import {panelView} from './panel-view.js';

// The same as the extension's panel in ui/panel.js.
const FRESH_SECONDS = 5 * 60;
const PROGRAMS_REFRESH_SECONDS = 3;
const PLAY_SECONDS = 60;

// What can be asked for on each screen. Anything else comes from a page that shows
// an older screen, and is passed over.
const ACTIONS = {
    overview: ['review', 'preferences'],
    advice: ['back', 'check', 'tick', 'submit', 'openFolder', 'explain', 'send', 'preferences'],
    confirm: ['back', 'remove'],
    cleaning: [],
    result: ['done'],
};

/**
 * The panel without its window: which screen it is on, what that says, and what each
 * press does. It follows the extension's panel, screen by screen.
 *
 * The page asks for things by name. Only here is it known what was ticked and
 * confirmed, so the page never says which items to remove.
 */
export class Panel {
    /**
     * @param {object} options
     * @param {object} options.engine
     * @param {import('../../../extension/panel/scanner.js').Scanner} options.scanner
     * @param {import('./explain.js').Explanations} options.explanations
     * @param {{close: () => void, openPreferences: () => void, openFolder: (path: string) => void}} options.desktop
     * @param {(pose: string|null) => void} options.setPose a pose over the one the
     *     readings give, or null to follow them again
     * @param {() => void} options.changed called whenever it has something else to show
     * @param {() => number} [options.now] wall-clock seconds
     */
    constructor({engine, scanner, explanations, desktop, setPose, changed, now = wallClock}) {
        this._engine = engine;
        this._desktop = desktop;
        this._setPose = setPose;
        this._changed = changed;
        this._now = now;
        this._scanner = scanner;
        this._explanations = explanations;
        this._screen = 'overview';
        this._isOpen = false;
        this._readings = 0;
        this._reading = null;
        this._mood = {pose: 'watch', reasons: []};
        this._programs = {state: 'measuring'};
        this._measuring = null;
        this._programsTimer = null;
        this._confirmations = 0;
        this._confirmation = null;
        this._cleaning = null;
        this._cleaned = null;
        this._result = null;
        this._playTimer = null;
        scanner.watch(() => this._changed());
    }

    /** Whether the panel is open or cleaning: no time for a background scan. */
    get busy() {
        return this._isOpen || this._cleaning !== null;
    }

    /** Settles when the cleanup that runs has ended, or null if none does. It never fails. */
    get cleaned() {
        return this._cleaned;
    }

    get view() {
        return panelView({
            screen: this._screen,
            advice: this._scanner.advice,
            now: this._now(),
            reading: this._reading,
            measured: this._readings > 1,
            mood: this._mood,
            programs: this._programs,
            explanationOf: id => this._explanations.of(id),
            confirmation: this._confirmation,
            cleaning: this._cleaning,
            result: this._result,
        });
    }

    /** The latest reading and mood, every few seconds. */
    update(reading, mood) {
        this._readings++;
        this._reading = reading;
        this._mood = mood;
        this._changed();
    }

    /** Does what the page asks for, if its screen offers that. */
    act(name, value) {
        if (ACTIONS[this._screen].includes(name))
            this[`_${name}`](value);
    }

    // ----- Opening and closing -----

    opened() {
        this._isOpen = true;
        // A confirmation left open is asked for again.
        if (this._screen === 'confirm')
            this._show('advice');
        const {finishedAt} = this._scanner.advice;
        const age = this._now() - finishedAt;
        const fresh = finishedAt !== null && age >= 0 && age <= FRESH_SECONDS;
        if (!this._scanner.scanning && !this._cleaning && !fresh)
            this._scanner.scan();
        this._measurePrograms();
        this._changed();
    }

    closed() {
        this._isOpen = false;
        this._stopPrograms();
        this._explanations.clear();
        // Only a scan: a cleanup that has started always finishes.
        this._scanner.stop();
    }

    _show(screen) {
        this._screen = screen;
        if (screen !== 'confirm')
            this._confirmation = null;
        if (screen !== 'advice')
            this._explanations.clear();
        this._changed();
    }

    _measurePrograms() {
        this._stopPrograms();
        const measuring = this._engine.programs();
        this._measuring = measuring;
        const show = programs => {
            if (this._measuring !== measuring)
                return false;
            this._measuring = null;
            this._programs = programs;
            this._changed();
            return true;
        };
        measuring.result.then(({cpu, memory}) => {
            if (show({state: 'measured', cpu, memory}))
                this._programsTimer = setTimeout(() => this._measurePrograms(), PROGRAMS_REFRESH_SECONDS * 1000);
        }).catch(error => {
            if (show({state: 'unreadable'}))
                logError(error, 'Mitoshi could not list programs');
        });
    }

    _stopPrograms() {
        clearTimeout(this._programsTimer);
        this._measuring?.stop();
        this._measuring = null;
    }

    // ----- What the screens offer -----

    _found(id) {
        for (const {check, findings} of this._scanner.advice.sections) {
            const finding = findings.find(one => one.id === id);
            if (finding)
                return {finding, check};
        }
        return null;
    }

    _review() {
        this._show('advice');
    }

    _back() {
        this._show(this._screen === 'confirm' ? 'advice' : 'overview');
    }

    _check() {
        this._scanner.scan();
    }

    _preferences() {
        this._desktop.close();
        this._desktop.openPreferences();
    }

    _tick(choice) {
        const found = this._found(choice?.id);
        if (found)
            this._scanner.advice.choose(found.finding, choice.on === true);
        this._changed();
    }

    _openFolder(id) {
        const path = this._found(id)?.finding.details?.path;
        if (!path)
            return;
        this._desktop.close();
        this._desktop.openFolder(path);
    }

    _explain(id) {
        const found = this._found(id);
        if (found)
            this._explanations.toggle(found.finding, found.check);
    }

    _send(id) {
        this._explanations.send(id);
    }

    _submit() {
        const items = this._scanner.advice.selection;
        if (items.length === 0)
            return;
        // What the confirmation lists is what Remove sends, whatever changes meanwhile.
        this._confirmation = Object.freeze({
            number: ++this._confirmations,
            items: Object.freeze(items),
            bytes: this._scanner.advice.selectedBytes,
        });
        this._show('confirm');
    }

    /** @param {number} number the confirmation the page shows */
    _remove(number) {
        if (!this._confirmation || number !== this._confirmation.number)
            return;
        const {items} = this._confirmation;
        const cleaning = new Cleaning(items);
        this._cleaning = cleaning;
        // Forgotten now, not at the end: if the app is ended meanwhile, starting it
        // again must not bring back items that are gone.
        this._scanner.forget();
        this._setPose('patrol');
        this._show('cleaning');
        const {done} = this._engine.clean(items.map(({id}) => id), line => {
            cleaning.add(line);
            this._changed();
        });
        this._cleaned = done.then(() => null, error => error.message).then(failure => {
            this._cleaning = null;
            this._cleaned = null;
            this._result = {result: cleaning.result, failure};
            if (failure)
                this._setPose(null);
            else
                this._play();
            this._show('result');
        });
    }

    _play() {
        this._setPose('play');
        clearTimeout(this._playTimer);
        this._playTimer = setTimeout(() => this._setPose(null), PLAY_SECONDS * 1000);
    }

    _done() {
        clearTimeout(this._playTimer);
        this._setPose(null);
        this._result = null;
        this._show('overview');
        this._scanner.scan();
    }

    /** Ends what can be ended. A cleanup that has started is left to finish. */
    destroy() {
        this.closed();
        clearTimeout(this._playTimer);
    }
}
