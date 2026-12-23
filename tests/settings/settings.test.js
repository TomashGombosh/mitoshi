import GLib from 'gi://GLib';

import {loadConfig, saveConfig} from '../../extension/engine/adapters/config.js';
import {
    addFolder, expandHome, folderProblem, removeFolder, shortenHome, WOLF_POSITIONS, wolfPlace, wolfPositionAt,
} from '../../extension/engine/domain/settings.js';
import {leftAlone} from '../../extension/engine/domain/paths.js';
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

test('a folder is left alone inside one to ignore, and when it holds one', () => {
    const ignore = ['/h/me/keep', '/h/me/code/app/secret'];
    assertEqual(['/h/me/keep', '/h/me/keep/a', '/h/me/code/app', '/h/me', '/'].map(path => leftAlone(path, ignore)),
        [true, true, true, true, true]);
    assertEqual(['/h/me/keeper', '/h/me/code/app/secrets', '/h/me/code/other'].map(path => leftAlone(path, ignore)),
        [false, false, false]);
    assertEqual(leftAlone('/h/me/keep', []), false);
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

test('the wolf sits in the chosen corner of what the top bar and dock leave free', () => {
    // A 1280 x 800 display to the right of another, with a 32 px top bar and a 70 px dock on its left.
    const area = {x: 1600 + 70, y: 32, width: 1210, height: 768};

    assertEqual(WOLF_POSITIONS.map(position => [position, wolfPlace(position, area, 256)]), [
        ['bottom-right', {x: 2880 - 256, y: 800 - 256}],
        ['bottom-left', {x: 1670, y: 800 - 256}],
        ['top-right', {x: 2880 - 256, y: 32}],
        ['top-left', {x: 1670, y: 32}],
    ]);
});

test('a wolf larger than the work area starts at its top left, wherever he was put', () => {
    const area = {x: 10, y: 20, width: 200, height: 100};
    for (const position of [...WOLF_POSITIONS, {x: 0.5, y: 0.5}])
        assertEqual([position, wolfPlace(position, area, 256)], [position, {x: 10, y: 20}]);
    assertEqual(wolfPositionAt({x: 150, y: 90}, area, 256), 'top-left');
});

test('a dropped wolf keeps his share of the free space when the work area changes', () => {
    const position = {x: 0.25, y: 1};
    assertEqual(wolfPlace(position, {x: 0, y: 32, width: 1280, height: 768}, 256), {x: 256, y: 32 + 512});
    // A dock appears on the left, then he moves to a larger display on the right.
    assertEqual(wolfPlace(position, {x: 70, y: 32, width: 1210, height: 768}, 256), {x: 70 + 239, y: 32 + 512});
    assertEqual(wolfPlace(position, {x: 1280, y: 0, width: 2560, height: 1440}, 256), {x: 1280 + 576, y: 1184});
});

test('dropped past an edge he stops at it, and in a corner he gets its name', () => {
    const area = {x: 1670, y: 32, width: 1210, height: 768};
    const middle = {x: 1670 + 477, y: 32 + 256};
    const far = 5000;

    assertEqual([
        wolfPositionAt(middle, area, 256),
        wolfPositionAt({...middle, x: -far}, area, 256),
        wolfPositionAt({...middle, x: far}, area, 256),
        wolfPositionAt({...middle, y: -far}, area, 256),
        wolfPositionAt({...middle, y: far}, area, 256),
    ], [{x: 0.5, y: 0.5}, {x: 0, y: 0.5}, {x: 1, y: 0.5}, {x: 0.5, y: 0}, {x: 0.5, y: 1}]);
    for (const position of WOLF_POSITIONS)
        assertEqual(wolfPositionAt(wolfPlace(position, area, 256), area, 256), position);
    assertEqual(wolfPositionAt({x: far, y: far}, area, 256), 'bottom-right');
});

test('he stays on the very pixel where he was dropped, on displays of any size', () => {
    for (const width of [800, 1366, 3840, 7680, 10255]) {
        const area = {x: 7, y: 32, width, height: 1048};
        const moved = [];
        for (let x = area.x; x <= area.x + width - 256; x++) {
            const place = wolfPlace(wolfPositionAt({x, y: 400}, area, 256), area, 256);
            if (place.x !== x || place.y !== 400)
                moved.push([width, x, place]);
        }
        assertEqual(moved, []);
    }
});
