import {homedir} from 'node:os';
import {dirname} from 'node:path';

import {addFolder, folderProblem, removeFolder} from '../../../extension/engine/domain/settings.js';
import {checkKeyProvider, ExplanationError, OPENROUTER_DEFAULT_MODEL, providers, validModel}
    from '../../../extension/panel/explanations.js';
import {realPath, slashed} from '../../engine/adapters/folders.js';
import {preferencesView} from './preferences-view.js';
import {SWITCHES} from './settings.js';

const PROVIDERS = Object.keys(providers);
const LISTS = ['projectFolders', 'ignore'];

/** Why a folder cannot be a project folder, or null. Windows has a whole disk for each letter. */
export const projectFolderProblem = (path, home) => folderProblem(path, home) ??
    (dirname(path) === path ? 'Choose a folder on the disk, not all of it' : null);

// What a setting is, or why it cannot be read. Saving over such a file would lose it.
function attempt(read) {
    try {
        return {value: read(), problem: null};
    } catch (error) {
        return {value: null, problem: error.message};
    }
}

/**
 * The preferences without their window. Each change is saved at once. A settings file
 * that cannot be read is shown as such and never written over.
 */
export class Preferences {
    /**
     * @param {object} options
     * @param {import('./settings.js').Settings} options.settings
     * @param {{lookup: Function, store: Function, clear: Function, place: string}} options.keys
     *     where API keys are kept, and what the user calls that place
     * @param {{available: boolean, on: boolean}} options.login whether the app opens at login
     * @param {() => Promise<Array<{path: string, checkouts: number}>>} options.suggest
     * @param {() => Promise<string|null>} options.chooseFolder null if the user gave up
     * @param {() => void} options.changed called whenever there is something else to show
     * @param {() => void} options.saved called after a setting was saved
     * @param {string} [options.home]
     */
    constructor({settings, keys, login, suggest, chooseFolder, changed, saved, home = realPath(homedir())}) {
        this._settings = settings;
        this._keys = keys;
        this._login = login;
        this._suggest = suggest;
        this._chooseFolder = chooseFolder;
        this._changed = changed;
        this._saved = saved;
        this._home = home;
        this._suggestions = [];
        this._notice = null;
        this._notices = 0;
        this._provider = null;
        this._busy = false;
        // A field typed in keeps its text until this changes.
        this._forms = 0;
    }

    get view() {
        const explanations = attempt(() => this._settings.explanations);
        const provider = this._provider ??
            (PROVIDERS.includes(explanations.value?.provider) ? explanations.value.provider : PROVIDERS[0]);
        const defaultModel = provider === 'OpenRouter' ? OPENROUTER_DEFAULT_MODEL : '';
        return preferencesView({
            home: this._home,
            folders: attempt(() => this._settings.folders),
            suggestions: this._suggestions,
            switches: Object.fromEntries(SWITCHES.map(name => [name, attempt(() => this._settings.isOn(name))])),
            wolfPosition: attempt(() => this._settings.wolfPosition),
            login: {available: this._login.available, on: this._login.on},
            explain: {
                ...explanations,
                providers: PROVIDERS,
                provider,
                defaultModel,
                model: explanations.value?.provider === provider ? explanations.value.model : defaultModel,
                busy: this._busy,
                form: this._forms,
            },
            notice: this._notice,
        });
    }

    /** Looks for folders to suggest. */
    async opened() {
        this._notice = null;
        this._provider = null;
        this._changed();
        try {
            this._suggestions = await this._suggest();
            this._changed();
        } catch (error) {
            this._tell(`Could not look for folders: ${error.message}`);
        }
    }

    /** Does what the page asks for. A failure is told to the user, and what is shown is what is saved. */
    async act(name, value) {
        const actions = {
            addFolder: () => this._add(value),
            removeFolder: () => this._remove(value),
            addSuggestion: () => this._addSuggestion(value),
            switch: () => this._switch(value),
            corner: () => this._save(() => this._settings.saveWolfPosition(value)),
            login: () => this._openAtLogin(value.on === true),
            provider: () => this._chooseProvider(value),
            enable: () => this._explain(() => this._enable(value)),
            disable: () => this._explain(() => this._turnOff()),
            forget: () => this._explain(() => this._forget()),
        };
        if (!Object.hasOwn(actions, name))
            return;
        this._notice = null;
        try {
            await actions[name]();
        } catch (error) {
            this._tell(error.message);
        }
        this._changed();
    }

    _tell(message) {
        // Numbered, so that the same words twice are announced twice.
        this._notice = {number: ++this._notices, message};
        this._changed();
    }

    _save(change) {
        change();
        this._saved();
    }

    // ----- Folders -----

    _changeFolders(list, update, path) {
        const {folders} = this._settings;
        this._save(() => this._settings.saveFolders({...folders, [list]: update(folders[list], path)}));
    }

    async _add(list) {
        if (!LISTS.includes(list))
            return;
        const chosen = await this._chooseFolder();
        if (chosen === null)
            return;
        // Without links, as the engine names what it finds.
        const path = realPath(slashed(chosen));
        const problem = list === 'projectFolders' ? projectFolderProblem(path, this._home) : null;
        if (problem)
            throw new Error(problem);
        this._changeFolders(list, addFolder, path);
    }

    _remove({list, path}) {
        if (LISTS.includes(list))
            this._changeFolders(list, removeFolder, path);
    }

    // Only a folder that was suggested: the page cannot add one of its own.
    _addSuggestion(path) {
        if (this._suggestions.some(suggestion => suggestion.path === path))
            this._changeFolders('projectFolders', addFolder, path);
    }

    // ----- What is on or off -----

    _switch({id, on}) {
        if (SWITCHES.includes(id))
            this._save(() => this._settings.saveSwitch(id, on === true));
    }

    _openAtLogin(on) {
        if (!this._login.available)
            return;
        this._login.on = on;
        if (this._login.on !== on)
            throw new Error('The system did not change this. Look in its own settings for what opens at login.');
    }

    // ----- Explain -----

    _chooseProvider(name) {
        if (!PROVIDERS.includes(name))
            return;
        this._provider = name;
        this._forms++;
    }

    async _explain(change) {
        if (this._busy)
            return;
        this._busy = true;
        this._changed();
        try {
            await change();
        } catch (error) {
            throw error instanceof ExplanationError ? error
                : new Error(`Could not update Explain. Check ${this._keys.place} and your settings file.`, {cause: error});
        } finally {
            this._busy = false;
        }
    }

    async _enable({provider, model, key}) {
        const id = String(model).trim();
        const secret = String(key).trim();
        const selectedKey = PROVIDERS.includes(provider) && validModel(id) && (secret || await this._keys.lookup(provider));
        if (!selectedKey)
            throw new ExplanationError('Enter a model ID and API key for this provider.');
        checkKeyProvider(provider, selectedKey);
        if (secret)
            await this._keys.store(provider, secret);
        this._save(() => this._settings.saveExplanations({provider, model: id}));
        this._forms++;
        this._tell('Explain is enabled. Review each request in the cleanup panel.');
    }

    _turnOff() {
        this._save(() => this._settings.saveExplanations(null));
        this._forms++;
    }

    async _forget() {
        const saved = this._settings.explanations;
        const provider = this._provider ?? saved?.provider ?? PROVIDERS[0];
        if (saved?.provider === provider)
            this._turnOff();
        await this._keys.clear(provider);
        this._forms++;
        this._tell(`Removed the saved key for ${provider}.`);
    }
}
