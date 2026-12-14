import GLib from 'gi://GLib';

import {output} from '../../extension/engine/adapters/run.js';
import {write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

// GLib reads XDG_CONFIG_HOME once per process, so each case runs in its own.
const [adapter] = GLib.filename_from_uri(
    GLib.uri_resolve_relative(import.meta.url, '../../extension/engine/adapters/config.js', GLib.UriFlags.NONE));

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
