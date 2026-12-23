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
        const saves = [];
        let changed;
        const page = wolfPage({
            store: {
                load: () => loadWolfPosition(file),
                save: position => {
                    saves.push(position);
                    saveWolfPosition(position, file);
                },
                follow: callback => {
                    changed = callback;
                },
            },
            notify: message => messages.push(message),
        });
        // As a drag does it: saved by the Shell, then heard of here.
        const drop = position => {
            saveWolfPosition(position, file);
            changed(position);
        };
        await use({row: cornerOf(page), file, messages, saves, drop, follows: Boolean(changed)});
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

const CORNERS = ['Bottom right', 'Bottom left', 'Top right', 'Top left'];
const saved = file => JSON.parse(read(file)).wolfPosition;

test('a wolf placed by hand is shown as such, and a corner replaces that place', () =>
    withPage('{"ignore": [], "wolfPosition": {"x": 0.4, "y": 1}}', ({row, file, messages}) => {
        assertEqual([row.selected_item.string, names(row)],
            ['Placed by hand', [...CORNERS, 'Placed by hand']]);
        assertEqual(saved(file), {x: 0.4, y: 1});

        row.selected = 1;
        assertEqual(JSON.parse(read(file)), {ignore: [], wolfPosition: 'bottom-left'});
        // The way back.
        row.selected = 4;
        assertEqual([saved(file), messages], [{x: 0.4, y: 1}, []]);
    }));

test('the page follows him when he is dragged while it is open, and saves nothing by that', () =>
    withPage('{"wolfPosition": "top-left"}', ({row, file, saves, drop}) => {
        assertEqual(names(row), CORNERS);
        for (const place of [{x: 0.4, y: 1}, {x: 0.6, y: 0}]) {
            drop(place);
            assertEqual([row.selected_item.string, names(row).length, saved(file)], ['Placed by hand', 5, place]);
        }
        drop('top-right');
        assertEqual([row.selected_item.string, saved(file), saves], ['Top right', 'top-right', []]);
        // The corner he had when the page was opened can be chosen again, and so can his last place.
        row.selected = 3;
        assertEqual(saved(file), 'top-left');
        row.selected = 4;
        assertEqual(saved(file), {x: 0.6, y: 0});
    }));

test('a settings file that cannot be read, or an unknown corner, is shown and never overwritten', async () => {
    for (const settings of ['{not json', '{"wolfPosition": "middle"}']) {
        await withPage(settings, ({row, file, follows}) => {
            assertEqual([row.sensitive, row.subtitle.startsWith('The settings file cannot be read')], [false, true]);
            row.selected = 2;
            assertEqual(read(file), settings);
            // So the row stays off, also when he is dragged once the file is right again.
            assertEqual(follows, false);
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
        }, follow: () => {}},
        notify: message => messages.push(message),
    });
    const row = cornerOf(page);

    row.selected = 3;

    assertEqual([row.selected_item.string, saves, messages], ['Bottom left', ['top-left'], ['The disk is full']]);
});
