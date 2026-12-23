import assert from 'node:assert/strict';
import process from 'node:process';
import {test} from 'node:test';

import {broadFolders, places} from '../../../desktop/engine/systems/linux.js';
import {link, makeFolder, withFolder, write} from '../../fixture.js';

// Runs `use` with these variables, and puts back what was there.
function withVariables(values, use) {
    const before = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
    const set = variables => Object.entries(variables).forEach(([name, value]) => {
        if (value === undefined)
            delete process.env[name];
        else
            process.env[name] = value;
    });
    set(values);
    try {
        use();
    } finally {
        set(before);
    }
}

const NONE = {XDG_CACHE_HOME: undefined, XDG_CONFIG_HOME: undefined, XDG_DATA_HOME: undefined};

test('settings, the last scan and the Trash are where the extension has them', () => withFolder(home => {
    const usual = {
        settings: `${home}/.config/mitoshi-cleaner/config.json`,
        lastScan: `${home}/.cache/mitoshi-cleaner/last-scan.json`,
        trash: `${home}/.local/share/Trash`,
    };
    withVariables({...NONE, HOME: home}, () => assert.deepEqual(places(), usual));
    // Only full paths count.
    withVariables({XDG_CACHE_HOME: 'cache', XDG_CONFIG_HOME: '', XDG_DATA_HOME: './data', HOME: home},
        () => assert.deepEqual(places(), usual));

    makeFolder(`${home}/disk/data`);
    link(`${home}/data`, `${home}/disk/data`);
    withVariables({XDG_CACHE_HOME: '/c', XDG_CONFIG_HOME: '/s', XDG_DATA_HOME: `${home}/data`, HOME: home},
        () => assert.deepEqual(places(), {
            settings: '/s/mitoshi-cleaner/config.json',
            lastScan: '/c/mitoshi-cleaner/last-scan.json',
            trash: `${home}/disk/data/Trash`,
        }));
}));

test('Desktop, Documents and Downloads are known in the user\'s language', () => withFolder(home => {
    write(`${home}/.config/user-dirs.dirs`, [
        '# XDG_DESKTOP_DIR="$HOME/Old"',
        'XDG_DESKTOP_DIR="$HOME/Arbeitsfläche"',
        'XDG_DOCUMENTS_DIR="/data/Dokumente"',
        'XDG_MUSIC_DIR="$HOME/Musik"',
    ].join('\n'));

    withVariables({...NONE, HOME: home}, () => assert.deepEqual(broadFolders(), [
        `${home}/Arbeitsfläche`, '/data/Dokumente', `${home}/Desktop`, `${home}/Documents`, `${home}/Downloads`,
    ]));
}));
