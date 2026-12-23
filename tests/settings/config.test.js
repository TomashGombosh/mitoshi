import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {
    loadAskGitHub, loadBackgroundScans, loadConfig, loadPreselect, loadWolfPosition,
    saveAskGitHub, saveBackgroundScans, saveConfig, savePreselect, saveWolfPosition,
} from '../../extension/engine/adapters/config.js';
import {output} from '../../extension/engine/adapters/run.js';
import {saveSetting} from '../../extension/engine/adapters/settings-file.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, assertFails, test} from '../harness.js';

// GLib reads XDG_CONFIG_HOME once per process, so each case runs in its own.
const [adapter] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/adapters/config.js', GLib.UriFlags.NONE));

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

function load(contents) {
    const home = GLib.Dir.make_tmp('mitoshi-config-XXXXXX');
    try {
        if (contents !== null)
            write(`${home}/mitoshi-cleaner/config.json`, contents);
        const script = `import {loadConfig} from 'file://${adapter}';
            try { print(JSON.stringify(loadConfig())); } catch (error) { print(error.message); }`;
        write(`${home}/load.js`, script);
        return output(['env', `XDG_CONFIG_HOME=${home}`, 'gjs', '-m', `${home}/load.js`]).trim();
    } finally {
        output(['rm', '-rf', '--', home]);
    }
}

test('without a config file no folders are chosen', () => {
    assertEqual(JSON.parse(load(null)), {projectFolders: [], ignore: []});
});

test('folders in the config file are made absolute', () => {
    const config = JSON.parse(load('{"projectFolders": ["~/work/", "/srv/code"]}'));
    assertEqual(config.projectFolders, [`${GLib.get_home_dir()}/work`, '/srv/code']);
});

test('a relative or malformed folder list is refused', () => {
    assertEqual(load('{"projectFolders": ["work"]}'), '"projectFolders" needs full paths, not work');
    assertEqual(load('{"ignore": "/srv"}'), '"ignore" must be a list of folders');
});

test('background checks are on unless turned off, and turning them off keeps the folders', () => withFolder(root => {
    const file = `${root}/config.json`;
    assertEqual(loadBackgroundScans(file), true);

    saveConfig({projectFolders: [`${GLib.get_home_dir()}/code`], ignore: []}, file);
    saveBackgroundScans(false, file);
    assertEqual([loadBackgroundScans(file), loadConfig(file).projectFolders], [false, [`${GLib.get_home_dir()}/code`]]);

    // Changing the folders keeps the setting.
    saveConfig({projectFolders: [], ignore: []}, file);
    assertEqual(JSON.parse(read(file)),
        {projectFolders: [], ignore: [], backgroundScans: false});
}));

test('a background setting that is not true or false is refused', () => withFolder(async root => {
    write(`${root}/config.json`, '{"backgroundScans": "no"}');
    await assertFails(() => loadBackgroundScans(`${root}/config.json`), /must be true or false/);
}));

test('asking GitHub and ticking items are on unless turned off, and saving keeps the rest', () => withFolder(async root => {
    const file = `${root}/config.json`;
    for (const [name, load, save] of [['askGitHub', loadAskGitHub, saveAskGitHub], ['preselect', loadPreselect, savePreselect]]) {
        output(['rm', '-f', file]);
        assertEqual([name, load(file)], [name, true]);

        write(file, '{"projectFolders": ["~/code"], "backgroundScans": false}');
        assertEqual([name, load(file)], [name, true]);
        save(false, file);
        assertEqual([load(file), JSON.parse(read(file))],
            [false, {projectFolders: ['~/code'], backgroundScans: false, [name]: false}]);

        for (const value of ['"no"', '0', '[]']) {
            write(file, `{"${name}": ${value}}`);
            await assertFails(() => load(file), new RegExp(`^"${name}" must be true or false$`));
        }
    }
}));

test('the wolf sits in the bottom right unless another corner is saved, and saving keeps the rest', () => withFolder(root => {
    const file = `${root}/config.json`;
    assertEqual(loadWolfPosition(file), 'bottom-right');

    write(file, '{"projectFolders": ["~/code"], "backgroundScans": false}');
    assertEqual(loadWolfPosition(file), 'bottom-right');
    saveWolfPosition('top-left', file);

    assertEqual(loadWolfPosition(file), 'top-left');
    assertEqual(JSON.parse(read(file)), {projectFolders: ['~/code'], backgroundScans: false, wolfPosition: 'top-left'});
}));

test('the wolf can also be anywhere between the corners', () => withFolder(root => {
    const file = `${root}/config.json`;
    write(file, '{"ignore": ["~/keep"], "wolfPosition": {"x": 0.4, "y": 1}}');
    assertEqual(loadWolfPosition(file), {x: 0.4, y: 1});
    saveWolfPosition({x: 0, y: 0.25}, file);
    assertEqual(JSON.parse(read(file)), {ignore: ['~/keep'], wolfPosition: {x: 0, y: 0.25}});
}));

test('an unknown corner or place is neither read nor saved', () => withFolder(async root => {
    const file = `${root}/config.json`;
    const problem = /^"wolfPosition" must be one of bottom-right, bottom-left, top-right, top-left, or a place such as /;
    for (const position of ['middle', 3, false, ['top-left'], {}, {x: 0.5}, {x: 0.5, y: '1'}, {x: -0.1, y: 0},
        {x: 0, y: 1.01}, {x: null, y: 0}]) {
        const contents = JSON.stringify({wolfPosition: position});
        write(file, contents);
        await assertFails(() => loadWolfPosition(file), problem);
        await assertFails(() => saveWolfPosition(position, file), problem);
        assertEqual(read(file), contents);
    }
}));

test('the Shell saves one setting without blocking, and keeps the others', () => withFolder(async root => {
    // The folder does not exist yet.
    const file = `${root}/mitoshi-cleaner/config.json`;
    await saveSetting('wolfPosition', {x: 0.4, y: 1}, file);
    assertEqual(JSON.parse(read(file)), {wolfPosition: {x: 0.4, y: 1}});

    write(file, '{"projectFolders": ["~/code"], "later": {"a": 1}, "wolfPosition": "top-left"}');
    await saveSetting('wolfPosition', 'top-right', file);
    assertEqual(JSON.parse(read(file)), {projectFolders: ['~/code'], later: {a: 1}, wolfPosition: 'top-right'});
    // As Preferences would write it: one setting a line, for people to read.
    const saved = read(file);
    assertEqual(saved.split('\n').slice(0, 2), ['{', '  "projectFolders": [']);
    saveWolfPosition('top-right', file);
    assertEqual(read(file), saved);
}));

test('the Shell leaves a settings file it cannot read as it is, and follows one that is a link', () => withFolder(async root => {
    const file = `${root}/config.json`;
    for (const contents of ['{not json', '["a list"]', '']) {
        write(file, contents);
        await assertFails(() => saveSetting('wolfPosition', 'top-left', file), /./);
        assertEqual(read(file), contents);
    }

    write(`${root}/dotfiles/mitoshi.json`, '{"ignore": []}');
    GLib.unlink(file);
    Gio.File.new_for_path(file).make_symbolic_link(`${root}/dotfiles/mitoshi.json`, null);
    await saveSetting('wolfPosition', 'top-left', file);
    assertEqual([GLib.file_test(file, GLib.FileTest.IS_SYMLINK), JSON.parse(read(`${root}/dotfiles/mitoshi.json`))],
        [true, {ignore: [], wolfPosition: 'top-left'}]);
}));
