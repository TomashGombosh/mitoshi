import GLib from 'gi://GLib';

import {Advice} from './advice.js';
import {engineLines} from './engine.js';

/** Seconds on the wall clock, which keeps counting while the computer sleeps. */
export const wallClock = () => GLib.get_real_time() / 1e6;

/**
 * The command, at the lowest processor and disk priority where the tools for
 * it are installed. The programs it starts get the same priority.
 */
export function lowPriority(argv) {
    const nice = GLib.find_program_in_path('nice');
    const ionice = GLib.find_program_in_path('ionice');
    return [
        ...nice ? [nice, '-n', '19'] : [],
        // -t runs the command even where the disk priority cannot be set.
        ...ionice ? [ionice, '-c', '3', '-t'] : [],
        ...argv,
    ];
}

/**
 * Runs scans in the engine and keeps the last one's advice. The advice is
 * saved after each scan and loaded when the extension starts again.
 */
export class Scanner {
    /**
     * @param {object} options
     * @param {string} options.engine the engine's main.js
     * @param {{load: () => Promise<object|null>, save: (snapshot: object) => void,
     *     clear: () => void}} options.store
     * @param {typeof engineLines} [options.run]
     * @param {() => number} [options.now] wall-clock seconds
     */
    constructor({engine, store, run = engineLines, now = wallClock}) {
        this.advice = new Advice();
        this._engine = engine;
        this._store = store;
        this._run = run;
        this._now = now;
        this._running = null;
        this._watchers = [];
        this._newer = false;
        this._destroyed = false;
        this.loaded = store.load().then(snapshot => {
            // A scan or a cleanup since then knows better.
            if (snapshot === null || this._newer || this._destroyed)
                return;
            this.advice.restore(snapshot);
            this._changed();
        });
    }

    get scanning() {
        return this._running !== null;
    }

    /** @param {() => void} changed called whenever the advice changes */
    watch(changed) {
        this._watchers.push(changed);
    }

    /**
     * Starts a scan, stopping one that runs.
     *
     * @param {{background?: boolean}} [options] a background scan runs at the lowest priority
     */
    scan({background = false} = {}) {
        this.stop();
        this._newer = true;
        this.advice.start();
        const argv = ['gjs', '-m', this._engine, 'scan', '--each'];
        const running = this._run(background ? lowPriority(argv) : argv, line => {
            if (this._running !== running)
                return;
            this.advice.add(line);
            this._changed();
        });
        this._running = running;
        running.done.then(() => null, error => error.message).then(failure => {
            if (this._running !== running)
                return;
            this._running = null;
            this.advice.finish(this._now(), failure);
            if (failure)
                logError(new Error(failure), 'Mitoshi could not check for files to clean');
            this._store.save(this.advice.snapshot());
            this._changed();
        });
        this._changed();
    }

    /** Stops a running scan. What it found so far stays. */
    stop() {
        if (this._running === null)
            return;
        this._running.stop();
        this._running = null;
        this.advice.stop();
    }

    /** Forgets the advice, after a cleanup made it out of date. */
    forget() {
        this.stop();
        this._newer = true;
        this.advice.reset();
        this._store.clear();
        this._changed();
    }

    destroy() {
        this._destroyed = true;
        this._watchers = [];
        this.stop();
    }

    _changed() {
        for (const changed of this._watchers)
            changed();
    }
}
