// The settings file, which the engine and the extension read too: saving one value
// keeps the others, and a file that cannot be read is never written over.
import assert from 'node:assert/strict';
import {
    chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync,
    writeFileSync,
} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {dirname, join, parse} from 'node:path';
import process from 'node:process';
import {test} from 'node:test';

import {readIfThere, removeIfThere, writePrivateFile, writeSettingsFile} from '../../../desktop/app/core/files.js';
import {placesOn} from '../../../desktop/app/core/places.js';
import {Preferences, projectFolderProblem} from '../../../desktop/app/core/preferences.js';
import {Settings, SWITCHES} from '../../../desktop/app/core/settings.js';
import {slashed} from '../../../desktop/engine/adapters/folders.js';
import {controlsOf, partsOf, wordsOf} from './stand-ins.js';

const onWindows = process.platform === 'win32';
// Windows keeps no such thing as a file only its owner can read in these numbers.
const modeOf = path => statSync(path).mode & 0o777;

async function withFolder(use) {
    // By its full name: Windows may give the temporary folder a short one.
    const folder = slashed(realpathSync.native(mkdtempSync(join(tmpdir(), 'mitoshi-settings-'))));
    try {
        return await use(folder);
    } finally {
        rmSync(folder, {recursive: true, force: true, maxRetries: 5});
    }
}

const withSettings = use => withFolder(folder => {
    const path = `${folder}/mitoshi-cleaner/config.json`;
    return use(new Settings(path), path, folder);
});

const write = (path, text) => {
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, text);
};

// ----- Where things live -----

test('each system has its own places for settings, the last scan and what the app remembers', () => {
    assert.deepEqual(placesOn('darwin', {}, '/Users/me'), {
        settings: '/Users/me/Library/Application Support/mitoshi-cleaner/config.json',
        lastScan: '/Users/me/Library/Caches/mitoshi-cleaner/last-scan.json',
        state: '/Users/me/Library/Application Support/mitoshi-cleaner/state.json',
        browser: '/Users/me/Library/Caches/mitoshi-cleaner/browser',
    });
    assert.deepEqual(placesOn('win32', {APPDATA: 'C:\\Users\\me\\AppData\\Roaming', LOCALAPPDATA: 'D:\\Local'}, 'C:\\Users\\me'), {
        settings: 'C:\\Users\\me\\AppData\\Roaming\\mitoshi-cleaner\\config.json',
        lastScan: 'D:\\Local\\mitoshi-cleaner\\last-scan.json',
        state: 'D:\\Local\\mitoshi-cleaner\\state.json',
        browser: 'D:\\Local\\mitoshi-cleaner\\browser',
    });
    assert.equal(placesOn('win32', {}, 'C:\\Users\\me').settings, 'C:\\Users\\me\\AppData\\Roaming\\mitoshi-cleaner\\config.json');
    // The same file as the extension's.
    assert.equal(placesOn('linux', {}, '/home/me').settings, '/home/me/.config/mitoshi-cleaner/config.json');
    assert.equal(placesOn('linux', {XDG_CONFIG_HOME: '/elsewhere', XDG_CACHE_HOME: 'not/a/full/path'}, '/home/me').settings,
        '/elsewhere/mitoshi-cleaner/config.json');
    assert.equal(placesOn('linux', {XDG_CACHE_HOME: 'not/a/full/path'}, '/home/me').lastScan,
        '/home/me/.cache/mitoshi-cleaner/last-scan.json');
});

// ----- Files -----

test('a file is replaced whole, in a folder made for it, and only its owner can read it', () => withFolder(folder => {
    const path = `${folder}/new/deeper/last-scan.json`;
    assert.equal(readIfThere(path), null);
    writePrivateFile(path, 'one');
    writePrivateFile(path, 'two');
    assert.equal(readIfThere(path), 'two');
    assert.deepEqual(readdirSync(dirname(path)), ['last-scan.json']);
    if (!onWindows) {
        assert.equal(modeOf(path), 0o600);
        assert.equal(modeOf(dirname(path)), 0o700);
    }
    removeIfThere(path);
    removeIfThere(path);
    assert.equal(existsSync(path), false);
}));

test('a write that fails leaves the file as it was, and nothing beside it', () => withFolder(folder => {
    // A folder is in the way of the file.
    mkdirSync(`${folder}/config.json/inside`, {recursive: true});
    assert.throws(() => writeSettingsFile(`${folder}/config.json`, '{}'));
    assert.deepEqual(readdirSync(folder), ['config.json']);
    assert.deepEqual(readdirSync(`${folder}/config.json`), ['inside']);
}));

test('a settings file keeps who may read it', {skip: onWindows}, () => withFolder(folder => {
    const path = `${folder}/config.json`;
    writeSettingsFile(path, '{}');
    assert.equal(modeOf(path), 0o600);
    chmodSync(path, 0o644);
    writeSettingsFile(path, '{"a": 1}');
    assert.equal(modeOf(path), 0o644);
}));

test('a settings file that is a link is written where it leads', {skip: onWindows}, () => withFolder(folder => {
    write(`${folder}/dotfiles/mitoshi.json`, '{"kept": true}');
    mkdirSync(`${folder}/config`);
    symlinkSync(`${folder}/dotfiles/mitoshi.json`, `${folder}/config/config.json`);

    new Settings(`${folder}/config/config.json`).saveSwitch('preselect', false);
    assert.equal(realpathSync(`${folder}/config/config.json`), `${folder}/dotfiles/mitoshi.json`);
    assert.deepEqual(JSON.parse(readFileSync(`${folder}/dotfiles/mitoshi.json`, 'utf8')), {kept: true, preselect: false});
}));

// ----- Settings -----

test('without a file nothing is chosen and every switch is on', () => withSettings(settings => {
    assert.deepEqual(settings.folders, {projectFolders: [], ignore: []});
    assert.deepEqual(SWITCHES.map(name => settings.isOn(name)), [true, true, true]);
    assert.equal(settings.wolfPosition, 'bottom-right');
    assert.equal(settings.explanations, null);
}));

test('saving one setting keeps the others, also those this version does not know', () => withSettings((settings, path) => {
    write(path, '{"later": {"a": [1]}, "askGitHub": false}');
    settings.saveSwitch('backgroundScans', false);
    settings.saveWolfPosition('top-left');
    settings.saveExplanations({provider: 'OpenRouter', model: 'openrouter/free', key: 'never saved'});
    settings.saveFolders({projectFolders: ['/srv/code'], ignore: []});

    const text = readFileSync(path, 'utf8');
    assert.deepEqual(JSON.parse(text), {
        later: {a: [1]}, askGitHub: false, backgroundScans: false, wolfPosition: 'top-left',
        explanations: {provider: 'OpenRouter', model: 'openrouter/free'}, projectFolders: ['/srv/code'], ignore: [],
    });
    // As the extension writes it.
    assert.ok(text.startsWith('{\n  "later"') && text.endsWith('}\n'), text);
    assert.equal(settings.isOn('backgroundScans'), false);
    assert.equal(settings.isOn('preselect'), true);

    settings.saveExplanations(null);
    assert.equal('explanations' in JSON.parse(readFileSync(path, 'utf8')), false);
}));

test('folders in the home folder are saved with ~, as the extension saves them', () => withSettings((settings, path) => {
    const home = slashed(homedir());
    settings.saveFolders({projectFolders: [`${home}/code`, '/srv/code'], ignore: [`${home}/code/keep`]});
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {projectFolders: ['~/code', '/srv/code'], ignore: ['~/code/keep']});
    assert.deepEqual(settings.folders.ignore, [`${home}/code/keep`]);
}));

test('a home folder known by two names is still written as ~', {skip: onWindows}, () => withSettings((settings, path, folder) => {
    mkdirSync(`${folder}/real-home/code`, {recursive: true});
    symlinkSync(`${folder}/real-home`, `${folder}/home`);
    const before = process.env.HOME;
    process.env.HOME = `${folder}/home`;
    try {
        // The folder chooser's answer has its links followed, the home folder's name may not.
        settings.saveFolders({projectFolders: [`${folder}/real-home/code`], ignore: [`${folder}/home/code/keep`]});
        assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {projectFolders: ['~/code'], ignore: ['~/code/keep']});
    } finally {
        process.env.HOME = before;
    }
}));

test('a file that cannot be read is an error, and is never written over', () => withSettings((settings, path) => {
    for (const text of ['{"projectFolders": [', '[]', 'null', '"text"']) {
        write(path, text);
        assert.throws(() => settings.folders);
        assert.throws(() => settings.isOn('preselect'));
        assert.throws(() => settings.wolfPosition);
        assert.throws(() => settings.explanations);
        assert.throws(() => settings.saveSwitch('preselect', false));
        assert.throws(() => settings.saveWolfPosition('top-left'));
        assert.throws(() => settings.saveFolders({projectFolders: [], ignore: []}));
        assert.throws(() => settings.saveExplanations(null));
        assert.equal(readFileSync(path, 'utf8'), text);
    }
    assert.deepEqual(readdirSync(dirname(path)), ['config.json']);
}));

test('a value of the wrong kind is refused, not guessed at', () => withSettings((settings, path) => {
    write(path, '{"preselect": "yes", "projectFolders": ["relative/path"], "wolfPosition": "middle"}');
    assert.throws(() => settings.isOn('preselect'), /"preselect" must be true or false/);
    assert.throws(() => settings.folders, /needs full paths/);
    assert.throws(() => settings.wolfPosition, /"wolfPosition" must be one of/);
    assert.equal(settings.isOn('askGitHub'), true);
}));

test('the wolf sits in a corner, or where he was dropped in GNOME', () => withSettings((settings, path) => {
    for (const [saved, expected] of [[null, 'bottom-right'], ['top-right', 'top-right'], [{x: 0.5, y: 1, z: 3}, {x: 0.5, y: 1}]]) {
        write(path, JSON.stringify({wolfPosition: saved}));
        assert.deepEqual(settings.wolfPosition, expected);
    }
    for (const wrong of ['middle', '', 3, true, [], {x: 0.5}, {x: 2, y: 0}, {x: '0', y: 0}, {x: -0.1, y: 0}]) {
        write(path, JSON.stringify({wolfPosition: wrong}));
        assert.throws(() => settings.wolfPosition, /"wolfPosition" must be one of/, JSON.stringify(wrong));
        assert.throws(() => settings.saveWolfPosition(wrong), JSON.stringify(wrong));
    }
    // Nothing is not a place to save: only a file may leave it out.
    for (const nothing of [null, undefined, NaN])
        assert.throws(() => settings.saveWolfPosition(nothing), /"wolfPosition" must be one of/);
}));

// ----- Preferences -----

test('the home folder, what holds it and a whole disk cannot be project folders', () => {
    const {root} = parse(process.cwd());
    assert.match(projectFolderProblem('/home/me', '/home/me'), /inside your home folder, not all of it/);
    assert.match(projectFolderProblem('/home', '/home/me'), /not all of it/);
    assert.match(projectFolderProblem('/', '/home/me'), /not all of it/);
    assert.match(projectFolderProblem(slashed(root), '/home/me'), /not all of it/);
    assert.equal(projectFolderProblem('/home/me/code', '/home/me'), null);
    assert.equal(projectFolderProblem('/srv/code', '/home/me'), null);
});

function preferences(settings, {home, chosen = null, suggestions = [], login = {available: true, on: false}} = {}) {
    const kept = new Map();
    const all = {
        kept, login, saved: 0, chosen,
        keys: {place: 'the stand-in', lookup: async provider => kept.get(provider) ?? null,
            store: async (provider, key) => void kept.set(provider, key), clear: async provider => void kept.delete(provider)},
    };
    all.preferences = new Preferences({
        settings, keys: all.keys, login, home,
        suggest: async () => suggestions,
        chooseFolder: async () => all.chosen,
        changed() {},
        saved: () => all.saved++,
    });
    all.words = () => wordsOf(all.preferences.view);
    return all;
}

test('a project folder is added only if it may be one, and saved at once', () => withSettings(async (settings, path, folder) => {
    const home = `${folder}/home`;
    mkdirSync(`${home}/code/keep`, {recursive: true});
    const all = preferences(settings, {home});

    for (const refused of [home, folder]) {
        all.chosen = refused;
        await all.preferences.act('addFolder', 'projectFolders');
        assert.match(all.words(), /not all of it/);
        assert.equal(existsSync(path), false);
    }
    all.chosen = null;
    await all.preferences.act('addFolder', 'projectFolders');
    assert.equal(existsSync(path), false, 'giving up saves nothing');

    all.chosen = `${home}/code`;
    await all.preferences.act('addFolder', 'projectFolders');
    // A list by another name is passed over, without a word.
    await all.preferences.act('addFolder', 'elsewhere');
    assert.deepEqual(partsOf(all.preferences.view).filter(part => part.role === 'alert'), []);
    all.chosen = `${home}/code/keep`;
    await all.preferences.act('addFolder', 'ignore');
    assert.deepEqual(settings.folders, {projectFolders: [`${home}/code`], ignore: [`${home}/code/keep`]});
    assert.equal(all.saved, 2);
    assert.doesNotMatch(all.words(), /not all of it/);

    await all.preferences.act('removeFolder', {list: 'projectFolders', path: `${home}/code`});
    await all.preferences.act('removeFolder', {list: 'constructor', path: `${home}/code/keep`});
    assert.deepEqual(settings.folders, {projectFolders: [], ignore: [`${home}/code/keep`]});
}));

test('a link is saved as the folder it leads to, as the engine names what it finds', {skip: onWindows},
    () => withSettings(async (settings, path, folder) => {
        const home = `${folder}/home`;
        mkdirSync(`${home}/real`, {recursive: true});
        symlinkSync(home, `${folder}/home-by-another-name`);
        symlinkSync(`${home}/real`, `${home}/link`);
        const all = preferences(settings, {home});

        all.chosen = `${folder}/home-by-another-name`;
        await all.preferences.act('addFolder', 'projectFolders');
        assert.match(all.words(), /not all of it/);
        all.chosen = `${home}/link`;
        await all.preferences.act('addFolder', 'projectFolders');
        assert.deepEqual(settings.folders.projectFolders, [`${home}/real`]);
    }));

test('only a folder that was suggested can be added as one', () => withSettings(async (settings, path, folder) => {
    const all = preferences(settings, {home: `${folder}/home`, suggestions: [{path: `${folder}/home/work`, checkouts: 3}]});
    await all.preferences.opened();
    assert.match(all.words(), /3 Git checkouts/);
    await all.preferences.act('addSuggestion', `${folder}/home`);
    await all.preferences.act('addSuggestion', '/');
    assert.equal(existsSync(path), false);
    await all.preferences.act('addSuggestion', `${folder}/home/work`);
    assert.deepEqual(settings.folders.projectFolders, [`${folder}/home/work`]);
}));

test('a settings file that cannot be read is shown as such and left alone', () => withSettings(async (settings, path, folder) => {
    write(path, '{"projectFolders": [');
    const all = preferences(settings, {home: `${folder}/home`, chosen: `${folder}/code`});
    assert.ok(controlsOf(all.preferences.view).length > 0);

    for (const [name, value] of [['addFolder', 'projectFolders'], ['switch', {id: 'preselect', on: false}],
        ['corner', 'top-left'], ['disable', null], ['enable', {provider: 'OpenRouter', model: 'openrouter/free', key: 'sk-or-v1-x'}]])
        await all.preferences.act(name, value);
    assert.equal(readFileSync(path, 'utf8'), '{"projectFolders": [');
    assert.equal(all.saved, 0);
}));

test('only known switches and corners are saved, and requests gone wrong say so', () => withSettings(async (settings, path, folder) => {
    const all = preferences(settings, {home: `${folder}/home`});
    await all.preferences.act('switch', {id: 'backgroundScans', on: false});
    await all.preferences.act('switch', {id: 'askGitHub', on: 'no'});
    await all.preferences.act('switch', {id: 'wolfPosition', on: false});
    await all.preferences.act('switch', {id: '__proto__', on: false});
    await all.preferences.act('corner', 'top-left');
    await all.preferences.act('corner', 'middle');
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {backgroundScans: false, askGitHub: false, wolfPosition: 'top-left'});

    for (const [name, value] of [['switch', null], ['removeFolder', null], ['login', null], ['enable', null], ['corner', null],
        ['constructor', null], ['_save', () => {}], [null, null]])
        await all.preferences.act(name, value);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {backgroundScans: false, askGitHub: false, wolfPosition: 'top-left'});
}));

test('opening at login is off until asked for, and a system that refuses is told', () => withSettings(async settings => {
    const login = {available: true, on: false};
    const all = preferences(settings, {home: '/home/me', login});
    await all.preferences.act('login', {on: true});
    assert.equal(login.on, true);
    await all.preferences.act('login', {on: 'yes'});
    assert.equal(login.on, false);

    const stubborn = preferences(settings, {home: '/home/me', login: {available: true, get on() {
        return false;
    }, set on(_on) {}}});
    await stubborn.preferences.act('login', {on: true});
    assert.match(stubborn.words(), /The system did not change this/);

    const without = {available: false, on: false};
    await preferences(settings, {home: '/home/me', login: without}).preferences.act('login', {on: true});
    assert.equal(without.on, false);
}));

test('Explain keeps the key out of the settings file', () => withSettings(async (settings, path) => {
    const all = preferences(settings, {home: '/home/me'});
    await all.preferences.act('enable', {provider: 'OpenRouter', model: 'openrouter/free', key: ''});
    assert.match(all.words(), /Enter a model ID and API key for this provider/);
    await all.preferences.act('enable', {provider: 'OpenRouter', model: 'not a model', key: 'sk-or-v1-secret'});
    await all.preferences.act('enable', {provider: 'Nobody', model: 'openrouter/free', key: 'sk-or-v1-secret'});
    assert.equal(existsSync(path), false);
    assert.equal(all.kept.size, 0);

    await all.preferences.act('enable', {provider: 'OpenRouter', model: ' openrouter/free ', key: ' sk-or-v1-secret '});
    assert.match(all.words(), /Explain is enabled/);
    assert.deepEqual([...all.kept], [['OpenRouter', 'sk-or-v1-secret']]);
    assert.equal(readFileSync(path, 'utf8'), '{\n  "explanations": {\n    "provider": "OpenRouter",\n    "model": "openrouter/free"\n  }\n}\n');
    assert.doesNotMatch(all.words(), /sk-or-v1/);

    // The saved key is used when none is typed.
    await all.preferences.act('enable', {provider: 'OpenRouter', model: 'openrouter/other', key: ''});
    assert.equal(settings.explanations.model, 'openrouter/other');

    await all.preferences.act('forget');
    assert.equal(all.kept.size, 0);
    assert.equal(settings.explanations, null);
    assert.match(all.words(), /Removed the saved key for OpenRouter/);
}));

test('keys that cannot be kept are a failure the user is told of, without the key', () => withSettings(async (settings, path) => {
    const all = preferences(settings, {home: '/home/me'});
    all.keys.store = async () => {
        throw new Error('locked: sk-or-v1-secret');
    };
    await all.preferences.act('enable', {provider: 'OpenRouter', model: 'openrouter/free', key: 'sk-or-v1-secret'});
    assert.match(all.words(), /Could not update Explain\. Check the stand-in and your settings file\./);
    assert.doesNotMatch(all.words(), /sk-or-v1/);
    assert.equal(existsSync(path), false);
}));
