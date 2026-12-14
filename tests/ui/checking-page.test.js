import Adw from 'gi://Adw';
import GLib from 'gi://GLib';

import {loadBackgroundScans, saveBackgroundScans} from '../../extension/engine/adapters/config.js';
import {checkingPage} from '../../extension/prefs/checking-page.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

Adw.init();

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

function switchOf(widget) {
    if (widget instanceof Adw.SwitchRow)
        return widget;
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = switchOf(child);
        if (found)
            return found;
    }
    return null;
}

function withPage(settings, use) {
    return withFolder(async root => {
        const file = `${root}/config.json`;
        if (settings !== null)
            write(file, settings);
        const messages = [];
        const page = checkingPage({
            store: {load: () => loadBackgroundScans(file), save: on => saveBackgroundScans(on, file)},
            notify: message => messages.push(message),
        });
        await use({row: switchOf(page), file, messages});
    });
}

test('background checks start on, and turning them off is saved with the other settings', () =>
    withPage('{"projectFolders": ["~/code"]}', ({row, file, messages}) => {
        assertEqual([row.active, row.sensitive, row.title], [true, true, 'Check in the background']);

        row.active = false;

        assertEqual(JSON.parse(read(file)), {projectFolders: ['~/code'], backgroundScans: false});
        assertEqual(messages, []);
    }));

test('a setting that was turned off shows as off', () =>
    withPage('{"backgroundScans": false}', ({row}) => {
        assertEqual(row.active, false);
    }));

test('a settings file that cannot be read is shown and never overwritten', () =>
    withPage('{not json', ({row, file}) => {
        assertEqual([row.sensitive, row.subtitle.startsWith('The settings file cannot be read')], [false, true]);
        assertEqual(read(file), '{not json');
    }));

test('a change that cannot be saved is undone and said', () => {
    const messages = [];
    const saves = [];
    const page = checkingPage({
        store: {load: () => true, save: on => {
            saves.push(on);
            throw new Error('The disk is full');
        }},
        notify: message => messages.push(message),
    });
    const row = switchOf(page);

    row.active = false;

    assertEqual([row.active, saves, messages], [true, [false], ['The disk is full']]);
});
