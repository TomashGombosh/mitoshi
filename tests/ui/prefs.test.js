import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {loadConfig, saveConfig} from '../../extension/engine/adapters/config.js';
import {foldersPage} from '../../extension/prefs/folders-page.js';
import {chooseFolder, suggestions} from '../../extension/prefs/system.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

Adw.init();

const [engine] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/main.js', GLib.UriFlags.NONE));

const home = GLib.get_home_dir();
const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

// Every visible widget of a type, in the order shown.
function all(widget, type) {
    if (!widget.visible)
        return [];
    const found = widget instanceof type ? [widget] : [];
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
        found.push(...all(child, type));
    return found;
}

const titles = page => all(page, Adw.ActionRow).map(row => row.title);
const buttons = (page, name) => all(page, Gtk.Button)
    .filter(button => button.label === name || button.tooltip_text === name);
const click = (page, name) => buttons(page, name)[0].emit('clicked');
// Lets promises that are already settled run their course.
const settled = () => new Promise(resolve => resolve()).then(() => {}).then(() => {});

function withPage(options, use) {
    return withFolder(async root => {
        const file = `${root}/config.json`;
        if (options.settings !== undefined)
            write(file, options.settings);
        const messages = [];
        const picks = [...options.picks ?? []];
        const page = foldersPage({
            home,
            store: {load: () => loadConfig(file), save: folders => saveConfig(folders, file)},
            suggest: async () => options.suggestions ?? [],
            chooseFolder: async () => picks.shift() ?? null,
            notify: message => messages.push(message),
        });
        await settled();
        await use({page, file, messages});
    });
}

const suggested = [{path: `${home}/code`, checkouts: 3}, {path: `${home}/R&D <old>`, checkouts: 1}];

test('a suggestion is added with one click and can be removed', () =>
    withPage({suggestions: suggested}, ({page, file}) => {
        assertEqual(titles(page), ['No folders chosen yet', '~/code', '~/R&D <old>']);

        click(page, 'Add ~/code');

        assertEqual(JSON.parse(read(file)).projectFolders, ['~/code']);
        assertEqual(titles(page), ['~/code', '~/R&D <old>']);

        click(page, 'Remove ~/code');

        assertEqual(JSON.parse(read(file)).projectFolders, []);
        assertEqual(titles(page), ['No folders chosen yet', '~/code', '~/R&D <old>']);
    }));

test('chosen and ignored folders are picked in a dialog and saved', () =>
    withPage({picks: [`${home}/work`, `${home}/work/keep`, null]}, async ({page, file, messages}) => {
        const [addProject, addIgnored] = buttons(page, 'Add folder…');

        addProject.emit('clicked');
        await settled();
        addIgnored.emit('clicked');
        await settled();
        addProject.emit('clicked');
        await settled();

        assertEqual(JSON.parse(read(file)), {projectFolders: ['~/work'], ignore: ['~/work/keep']});
        assertEqual(titles(page), ['~/work', '~/work/keep']);
        assertEqual(messages, []);

        click(page, 'Remove ~/work/keep');
        assertEqual(JSON.parse(read(file)).ignore, []);
    }));

test('the whole home folder is refused', () =>
    withPage({picks: [home]}, async ({page, file, messages}) => {
        buttons(page, 'Add folder…')[0].emit('clicked');
        await settled();

        assertEqual(messages, ['Choose a folder inside your home folder, not all of it']);
        assertEqual(GLib.file_test(file, GLib.FileTest.EXISTS), false);
    }));

test('a broken settings file is shown and never overwritten', () =>
    withPage({settings: '{not json', suggestions: suggested}, ({page, file}) => {
        assertEqual(titles(page), ['The settings file cannot be read']);
        assertEqual(all(page, Gtk.Button).filter(button => button.label !== null), []);
        assertEqual(read(file), '{not json');
    }));

test('the suggestions come from the engine', () => withFolder(async root => {
    GLib.mkdir_with_parents(`${root}/code/app/.git`, 0o755);
    const previous = GLib.getenv('HOME');
    GLib.setenv('HOME', root, true);
    try {
        assertEqual(await suggestions(engine), [{path: `${root}/code`, checkouts: 1}]);
    } finally {
        GLib.setenv('HOME', previous, true);
    }
}));

const pause = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

// Opens the real dialog and answers it as `answer` does.
async function answering(answer) {
    const window = new Gtk.Window();
    window.present();
    const choice = chooseFolder(window);
    let dialog;
    for (let tries = 0; !dialog && tries < 50; tries++) {
        await pause(100);
        dialog = Gtk.Window.list_toplevels().find(other => other instanceof Gtk.FileChooserDialog);
    }
    await answer(dialog);
    try {
        return await choice;
    } finally {
        window.destroy();
    }
}

test('closing the folder dialog chooses nothing', async () => {
    assertEqual(await answering(dialog => dialog.response(Gtk.ResponseType.CANCEL)), null);
});

test('a folder chosen through a link is the folder itself', () => withFolder(async root => {
    GLib.mkdir_with_parents(`${root}/code`, 0o755);
    Gio.File.new_for_path(`${root}/link`).make_symbolic_link(`${root}/code`, null);

    assertEqual(await answering(async dialog => {
        dialog.set_file(Gio.File.new_for_path(`${root}/link`));
        await pause(500);
        dialog.response(Gtk.ResponseType.ACCEPT);
    }), `${root}/code`);
}));
