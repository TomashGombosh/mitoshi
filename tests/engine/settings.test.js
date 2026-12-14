import GLib from 'gi://GLib';

import {loadConfig, saveConfig} from '../../extension/engine/adapters/config.js';
import {addFolder, expandHome, folderProblem, removeFolder, shortenHome}
    from '../../extension/engine/domain/settings.js';
import {suggestFolders} from '../../extension/engine/domain/suggest.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, assertFails, test} from '../harness.js';

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

test('the home folder is written as ~', () => {
    assertEqual(['~', '~/code', '/srv/~x', '~other'].map(path => expandHome(path, '/h/me')),
        ['/h/me', '/h/me/code', '/srv/~x', '~other']);
    assertEqual(['/h/me', '/h/me/code', '/h/meant'].map(path => shortenHome(path, '/h/me')),
        ['~', '~/code', '/h/meant']);
});

test('the whole home folder or disk cannot be a project folder', () => {
    for (const path of ['/h/me', '/h', '/'])
        assertEqual(folderProblem(path, '/h/me') !== null, true);
    assertEqual([folderProblem('/h/me/code', '/h/me'), folderProblem('/mnt/data', '/h/me')], [null, null]);
});

test('folders are listed once, in order', () => {
    assertEqual(addFolder(addFolder(['/b'], '/a'), '/b'), ['/a', '/b']);
    assertEqual(removeFolder(['/a', '/b'], '/a'), ['/b']);
});

test('saved folders are read back and other settings stay', () => withFolder(root => {
    const file = `${root}/new/config.json`;
    const home = GLib.get_home_dir();
    saveConfig({projectFolders: [`${home}/code`], ignore: []}, file);
    write(file, JSON.stringify({...JSON.parse(read(file)), provider: 'none'}));

    saveConfig({projectFolders: [`${home}/code`, '/mnt/data'], ignore: [`${home}/code/keep`]}, file);

    assertEqual(JSON.parse(read(file)), {
        projectFolders: ['~/code', '/mnt/data'], ignore: ['~/code/keep'], provider: 'none',
    });
    assertEqual(loadConfig(file),
        {projectFolders: [`${home}/code`, '/mnt/data'], ignore: [`${home}/code/keep`]});
}));

test('a settings file that cannot be read is left as it is', () => withFolder(async root => {
    for (const [text, problem] of [['{not json', /JSON/], ['[]', /does not hold settings/]]) {
        const file = `${root}/config.json`;
        write(file, text);
        await assertFails(() => saveConfig({projectFolders: [], ignore: []}, file), problem);
        assertEqual(read(file), text);
    }
}));

test('folders with checkouts are suggested, never a broad one', () => {
    const home = '/h';
    const broad = ['/h/Documents'];
    const checkouts = [
        '/h/code/one', '/h/code/two', '/h/code/two-worktrees/fix', '/h/code/group/three',
        '/h/Documents/notes', '/h/Documents/work/api', '/h/dotfiles', '/h',
    ];

    assertEqual(suggestFolders(checkouts, {home, broad}), [
        {path: '/h/code', checkouts: 4},
        {path: '/h/Documents/notes', checkouts: 1},
        {path: '/h/Documents/work', checkouts: 1},
        {path: '/h/dotfiles', checkouts: 1},
    ]);
});

test('only the eight fullest folders are suggested', () => {
    const checkouts = [...'abcdefghij'].map(name => `/h/${name}/repo`);

    assertEqual(suggestFolders([...checkouts, '/h/j/other'], {home: '/h', broad: []}).map(one => one.path),
        ['/h/j', ...[...'abcdefg'].map(name => `/h/${name}`)]);
});
