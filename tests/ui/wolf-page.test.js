import Adw from 'gi://Adw';
import GLib from 'gi://GLib';

import {loadWolfPosition, saveWolfPosition} from '../../extension/engine/adapters/config.js';
import {wolfPage} from '../../extension/prefs/wolf-page.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

Adw.init();

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

function cornerOf(widget) {
    if (widget instanceof Adw.ComboRow)
        return widget;
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = cornerOf(child);
        if (found)
            return found;
    }
    return null;
}

const names = row => Array.from({length: row.model.get_n_items()}, (_, index) => row.model.get_string(index));

function withPage(settings, use) {
    return withFolder(async root => {
        const file = `${root}/config.json`;
        if (settings !== null)
            write(file, settings);
        const messages = [];
        const page = wolfPage({
            store: {load: () => loadWolfPosition(file), save: position => saveWolfPosition(position, file)},
            notify: message => messages.push(message),
        });
        await use({row: cornerOf(page), file, messages});
    });
}

test('without a setting the bottom right shows, and nothing is saved by looking', () =>
    withPage(null, ({row, file}) => {
        assertEqual([row.title, row.selected_item.string, row.sensitive], ['Corner', 'Bottom right', true]);
        assertEqual(names(row), ['Bottom right', 'Bottom left', 'Top right', 'Top left']);
        assertEqual(GLib.file_test(file, GLib.FileTest.EXISTS), false);
    }));

test('each corner is saved under its own name, with the other settings', () =>
    withPage('{"projectFolders": ["~/code"], "wolfPosition": "top-left"}', ({row, file, messages}) => {
        assertEqual(row.selected_item.string, 'Top left');

        for (const [index, name] of names(row).entries()) {
            row.selected = index;
            assertEqual(JSON.parse(read(file)),
                {projectFolders: ['~/code'], wolfPosition: name.toLowerCase().replace(' ', '-')});
        }
        assertEqual(messages, []);
    }));

test('a settings file that cannot be read, or an unknown corner, is shown and never overwritten', async () => {
    for (const settings of ['{not json', '{"wolfPosition": "middle"}']) {
        await withPage(settings, ({row, file}) => {
            assertEqual([row.sensitive, row.subtitle.startsWith('The settings file cannot be read')], [false, true]);
            row.selected = 2;
            assertEqual(read(file), settings);
        });
    }
});

test('a corner that cannot be saved is undone and said', () => {
    const messages = [];
    const saves = [];
    const page = wolfPage({
        store: {load: () => 'bottom-left', save: position => {
            saves.push(position);
            throw new Error('The disk is full');
        }},
        notify: message => messages.push(message),
    });
    const row = cornerOf(page);

    row.selected = 3;

    assertEqual([row.selected_item.string, saves, messages], ['Bottom left', ['top-left'], ['The disk is full']]);
});
