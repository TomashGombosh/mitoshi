import GLib from 'gi://GLib';

import {openPaths, processPaths} from '../../extension/engine/adapters/processes.js';
import {clean} from '../../extension/engine/app/clean.js';
import {emulatorCleaner} from '../../extension/engine/cleaners/emulators.js';
import {withFolder, withProcess, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const usedPaths = () => [...processPaths(), ...openPaths()];

const cleanerFor = (home, ignore = []) =>
    emulatorCleaner({home, loadConfig: () => ({ignore}), usedPaths});

function addEmulator(home, name, folder = `${home}/.android/avd/${name}.avd`) {
    write(`${folder}/userdata.img`, 'x');
    write(`${home}/.android/avd/${name}.ini`, `avd.ini.encoding=UTF-8\npath=${folder}\npath.rel=avd/${name}.avd\n`);
    return folder;
}

const labels = cleaner => cleaner.scan().findings.map(item => item.label).sort();

test('a ticked emulator is removed with its settings, and only that one', () => withFolder(async home => {
    const old = addEmulator(home, 'old');
    const kept = addEmulator(home, 'kept');
    const cleaner = cleanerFor(home);
    const finding = cleaner.scan().findings.find(item => item.details.path === old);
    assertEqual([finding.label, finding.kind], ['Android emulator: old', 'permanent']);

    const report = await clean([cleaner], [finding.id]);

    assertEqual(report.removed.length, 1);
    assertEqual([exists(old), exists(`${home}/.android/avd/old.ini`)], [false, false]);
    assertEqual([exists(kept), exists(`${home}/.android/avd/kept.ini`)], [true, true]);
}));

test('a folder stored elsewhere, shared, missing or ignored is not offered', () => withFolder(home => {
    addEmulator(home, 'elsewhere', `${home}/Documents/device.avd`);
    addEmulator(home, 'odd', `${home}/.android/avd/not-an-emulator`);
    const shared = addEmulator(home, 'first');
    addEmulator(home, 'second', shared);
    write(`${home}/.android/avd/gone.ini`, `path=${home}/.android/avd/gone.avd\n`);
    addEmulator(home, 'mine');

    assertEqual(labels(cleanerFor(home, [`${home}/.android/avd/mine.avd`])), []);
    assertEqual(labels(cleanerFor(home)), ['Android emulator: mine']);
}));

test('a running emulator is kept', () => withFolder(async home => {
    const folder = addEmulator(home, 'phone');
    const cleaner = cleanerFor(home);
    const [finding] = cleaner.scan().findings;

    // The emulator holds its disk images open for as long as it runs.
    await withProcess(['sleep', '60'], {stdin: `${folder}/userdata.img`}, () => {
        assertEqual(cleaner.scan().findings[0].blockers, ['in use']);
        assertEqual(cleaner.remove(finding), {removed: false, reason: 'in use'});
    });
    assertEqual(exists(folder), true);
}));

test('an emulator used since the scan is kept', () => withFolder(home => {
    const folder = addEmulator(home, 'phone');
    const cleaner = cleanerFor(home);
    const [finding] = cleaner.scan().findings;

    write(`${folder}/snapshot`, 'x'.repeat(100000));

    assertEqual(cleaner.remove(finding), {removed: false, reason: 'changed since it was checked'});
    assertEqual(exists(folder), true);
}));
