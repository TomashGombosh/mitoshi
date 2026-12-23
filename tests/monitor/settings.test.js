import Gio from 'gi://Gio';

import {loadWolfPosition, saveBackgroundScans, saveWolfPosition} from '../../extension/engine/adapters/config.js';
import {preselect, saveSetting, wolfPosition} from '../../extension/engine/adapters/settings-file.js';
import {SettingWatch} from '../../extension/monitor/settings.js';
import {sleep, until, watches, withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

// Follows the wolf's corner in `file` while `use` runs.
async function following(file, use) {
    const seen = [];
    const watch = new SettingWatch({pick: wolfPosition, changed: position => seen.push(position), path: file});
    try {
        await use({seen, watch, reaches: position => until(position, () => seen.at(-1) === position, 10)});
    } finally {
        watch.destroy();
    }
}

test('a setting is handed over at the start and after each save', () => withFolder(async root => {
    const file = `${root}/config.json`;
    saveBackgroundScans(false, file);
    await following(file, async ({reaches}) => {
        await reaches('bottom-right');
        for (const position of ['top-left', 'top-right', 'bottom-left']) {
            saveWolfPosition(position, file);
            await reaches(position);
        }
        assertEqual(loadWolfPosition(file), 'bottom-left');
    });
}));

test('a place the Shell itself saved is reported back just as it was', () => withFolder(async root => {
    const file = `${root}/config.json`;
    saveWolfPosition('top-left', file);
    await following(file, async ({seen, reaches}) => {
        await reaches('top-left');
        await saveSetting('wolfPosition', {x: 0.4231, y: 1}, file);
        await until('the place', () => seen.at(-1) !== 'top-left', 10);
        await sleep(300);
        assertEqual([...new Set(seen.map(position => JSON.stringify(position)))], ['"top-left"', '{"x":0.4231,"y":1}']);
    });
}));

test('the first save is seen although its folder did not exist', () => withFolder(async root => {
    const file = `${root}/mitoshi-cleaner/config.json`;
    await following(file, async ({reaches}) => {
        await reaches('bottom-right');
        saveWolfPosition('top-left', file);
        await reaches('top-left');
    });
}));

test('a settings file that is a link is followed to where it leads', () => withFolder(async root => {
    write(`${root}/dotfiles/mitoshi.json`, '{"wolfPosition": "top-left"}');
    const file = `${root}/config.json`;
    Gio.File.new_for_path(file).make_symbolic_link(`${root}/dotfiles/mitoshi.json`, null);
    await following(file, async ({reaches}) => {
        await reaches('top-left');
        saveWolfPosition('bottom-left', file);
        await reaches('bottom-left');
    });
}));

test('a file that cannot be used changes nothing until it is right again', () => withFolder(async root => {
    const file = `${root}/config.json`;
    saveWolfPosition('top-left', file);
    await following(file, async ({seen, reaches}) => {
        await reaches('top-left');
        for (const contents of ['{not json', '{"wolfPosition": "middle"}']) {
            write(file, contents);
            await sleep(400);
            assertEqual([contents, seen.at(-1)], [contents, 'top-left']);
        }
        write(file, '{"wolfPosition": "top-right"}');
        await reaches('top-right');
    });
}));

test('what to do when the file cannot be used is up to whoever follows it', () => withFolder(async root => {
    const file = `${root}/config.json`;
    const seen = [];
    write(file, '{"preselect": true}');
    const watch = new SettingWatch({pick: preselect, changed: on => seen.push(on), failed: () => seen.push('failed'), path: file});
    try {
        await until('the setting', () => seen.at(-1) === true, 5);
        for (const contents of ['{not json', '{"preselect": "no"}']) {
            write(file, contents);
            await until('the failure', () => seen.at(-1) === 'failed', 5);
            write(file, '{"preselect": true}');
            await until('the setting again', () => seen.at(-1) === true, 5);
        }
        // Not a failure: the read was stopped.
        seen.length = 0;
        watch._monitor.emit('changed', null, null, Gio.FileMonitorEvent.CHANGED);
    } finally {
        watch.destroy();
    }
    await sleep(300);
    assertEqual(seen, []);
}));

test('once destroyed, a read under way gives nothing and the file is no longer watched', () => withFolder(async root => {
    const file = `${root}/config.json`;
    saveWolfPosition('top-left', file);
    const seen = [];
    const watch = new SettingWatch({pick: wolfPosition, changed: position => seen.push(position), path: file});
    await until('the watch to begin', () => watches(root), 5);
    seen.length = 0;

    // The save starts a read; destroying in the same turn finds it unfinished.
    watch._monitor.emit('changed', null, null, Gio.FileMonitorEvent.CHANGED);
    watch.destroy();
    saveWolfPosition('bottom-left', file);
    await sleep(500);

    assertEqual([seen, watches(root)], [[], false]);
}));

test('destroyed between the end of a read and the handing over, it gives nothing', () => withFolder(async root => {
    const seen = [];
    let picked = false;
    const watch = new SettingWatch({
        pick: settings => {
            picked = true;
            watch.destroy();
            return wolfPosition(settings);
        },
        changed: position => seen.push(position),
        path: `${root}/config.json`,
    });
    await until('the read to end', () => picked, 5);
    await sleep(100);
    assertEqual(seen, []);
}));
