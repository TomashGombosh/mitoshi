import Adw from 'gi://Adw';
import GLib from 'gi://GLib';

import {
    loadAskGitHub, loadBackgroundScans, loadPreselect,
    saveAskGitHub, saveBackgroundScans, savePreselect,
} from '../../extension/engine/adapters/config.js';
import {checkingPage} from '../../extension/prefs/checking-page.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

Adw.init();

// Each setting in the file, and the title of its row.
const ROWS = {
    backgroundScans: 'Check in the background',
    askGitHub: 'Ask GitHub about merged pull requests',
    preselect: 'Tick items that can be made again',
};
const SETTINGS = Object.keys(ROWS);

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

function switchesIn(widget) {
    if (widget instanceof Adw.SwitchRow)
        return [widget];
    const found = [];
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
        found.push(...switchesIn(child));
    return found;
}

const rowsOf = page => Object.fromEntries(switchesIn(page)
    .map(row => [SETTINGS.find(setting => ROWS[setting] === row.title) ?? row.title, row]));

function withPage(settings, use) {
    return withFolder(async root => {
        const file = `${root}/config.json`;
        if (settings !== null)
            write(file, settings);
        const messages = [];
        const page = checkingPage({
            stores: {
                backgroundScans: {load: () => loadBackgroundScans(file), save: on => saveBackgroundScans(on, file)},
                askGitHub: {load: () => loadAskGitHub(file), save: on => saveAskGitHub(on, file)},
                preselect: {load: () => loadPreselect(file), save: on => savePreselect(on, file)},
            },
            notify: message => messages.push(message),
        });
        await use({rows: rowsOf(page), file, messages});
    });
}

test('every setting starts on, and nothing is saved by looking', () =>
    withPage(null, ({rows, file}) => {
        assertEqual(Object.entries(rows).map(([setting, row]) => [setting, row.active, row.sensitive]),
            SETTINGS.map(setting => [setting, true, true]));
        assertEqual(GLib.file_test(file, GLib.FileTest.EXISTS), false);
    }));

test('turning one off is saved with the other settings', async () => {
    for (const setting of SETTINGS) {
        await withPage('{"projectFolders": ["~/code"]}', ({rows, file, messages}) => {
            rows[setting].active = false;

            assertEqual(JSON.parse(read(file)), {projectFolders: ['~/code'], [setting]: false});
            assertEqual(messages, []);
        });
    }
});

test('a setting that was turned off shows as off, and the others as on', async () => {
    for (const setting of SETTINGS) {
        await withPage(JSON.stringify({[setting]: false}), ({rows}) =>
            assertEqual(SETTINGS.filter(other => !rows[other].active), [setting]));
    }
});

test('a settings file that cannot be read is shown and never overwritten', () =>
    withPage('{not json', ({rows, file}) => {
        for (const row of Object.values(rows)) {
            assertEqual([row.sensitive, row.subtitle.startsWith('The settings file cannot be read')], [false, true]);
            row.active = !row.active;
        }
        assertEqual(read(file), '{not json');
    }));

test('a wrong value locks only its own row', () =>
    withPage('{"askGitHub": "no"}', ({rows}) => {
        assertEqual(SETTINGS.filter(setting => !rows[setting].sensitive), ['askGitHub']);
    }));

test('a change that cannot be saved is undone and said', () => {
    const messages = [];
    const saves = [];
    const store = setting => ({load: () => true, save: on => {
        saves.push([setting, on]);
        throw new Error(`${setting}: the disk is full`);
    }});
    const rows = rowsOf(checkingPage({
        stores: Object.fromEntries(SETTINGS.map(setting => [setting, store(setting)])),
        notify: message => messages.push(message),
    }));

    for (const setting of SETTINGS)
        rows[setting].active = false;

    assertEqual(SETTINGS.map(setting => rows[setting].active), [true, true, true]);
    assertEqual([saves, messages], [SETTINGS.map(setting => [setting, false]),
        SETTINGS.map(setting => `${setting}: the disk is full`)]);
});
