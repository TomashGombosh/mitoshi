import GLib from 'gi://GLib';

import {
    loadAskGitHub, loadBackgroundScans, loadConfig, loadPreselect, loadWolfPosition,
    saveAskGitHub, saveBackgroundScans, saveConfig, savePreselect, saveWolfPosition,
} from '../../extension/engine/adapters/config.js';
import {output} from '../../extension/engine/adapters/run.js';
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

test('an unknown corner is neither read nor saved', () => withFolder(async root => {
    const file = `${root}/config.json`;
    const problem = /^"wolfPosition" must be one of bottom-right, bottom-left, top-right, top-left$/;
    for (const contents of ['{"wolfPosition": "middle"}', '{"wolfPosition": 3}', '{"wolfPosition": ["top-left"]}']) {
        write(file, contents);
        await assertFails(() => loadWolfPosition(file), problem);
        await assertFails(() => saveWolfPosition('middle', file), problem);
        assertEqual(read(file), contents);
    }
}));
