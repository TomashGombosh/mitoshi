import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {removePaths} from '../../extension/engine/adapters/folders.js';
import {output} from '../../extension/engine/adapters/run.js';
import {clean} from '../../extension/engine/app/clean.js';
import {trashCleaner} from '../../extension/engine/cleaners/trash.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const loadConfig = () => ({ignore: []});

function throwAway(trash, name, contents = 'x') {
    write(`${trash}/files/${name}`, contents);
    write(`${trash}/info/${name.split('/')[0]}.trashinfo`, '[Trash Info]\n');
}

test('no Trash or an empty one is not listed', () => withFolder(root => {
    const cleaner = trashCleaner({trash: `${root}/Trash`, loadConfig});
    assertEqual(cleaner.scan().findings, []);

    GLib.mkdir_with_parents(`${root}/Trash/files`, 0o755);
    GLib.mkdir_with_parents(`${root}/Trash/info`, 0o755);
    assertEqual(cleaner.scan().findings, []);
}));

test('emptying removes what was thrown away and follows no link', () => withFolder(async root => {
    const trash = `${root}/Trash`;
    throwAway(trash, 'folder/inside.txt');
    throwAway(trash, '-rf');
    throwAway(trash, 'two words.txt');
    write(`${root}/precious/file`, 'x');
    Gio.File.new_for_path(`${trash}/files/link`).make_symbolic_link(`${root}/precious`, null);
    const cleaner = trashCleaner({trash, loadConfig});
    const [finding] = cleaner.scan().findings;
    assertEqual([finding.label, finding.kind], ['Trash (4 items)', 'permanent']);

    const report = await clean([cleaner], [finding.id]);

    assertEqual([report.removed.length, report.freedBytes], [1, finding.sizeBytes]);
    assertEqual(cleaner.scan().findings, []);
    assertEqual(exists(`${trash}/info/-rf.trashinfo`), false);
    assertEqual(exists(`${root}/precious/file`), true);
}));

test('something thrown away after the scan is not deleted unseen', () => withFolder(root => {
    const trash = `${root}/Trash`;
    throwAway(trash, 'seen.txt');
    const cleaner = trashCleaner({trash, loadConfig});
    const [finding] = cleaner.scan().findings;

    throwAway(trash, 'unseen.txt');

    assertEqual(cleaner.remove(finding), {removed: false, reason: 'changed since it was checked'});
    assertEqual([exists(`${trash}/files/seen.txt`), exists(`${trash}/files/unseen.txt`)], [true, true]);
}));

test('what cannot be deleted is reported and can still be restored', () => withFolder(async root => {
    const trash = `${root}/Trash`;
    throwAway(trash, 'stuck', 'x'.repeat(10000));
    throwAway(trash, 'loose', 'x'.repeat(10000));
    const cleaner = trashCleaner({trash, loadConfig,
        removePaths: paths => removePaths(paths.filter(path => !path.includes('files/stuck')))});
    const {id} = cleaner.scan().findings[0];

    const report = await clean([cleaner], [id]);

    assertEqual(report.skipped[0].reason, '1 could not be deleted');
    assertEqual(report.freedBytes > 0, true);
    assertEqual([exists(`${trash}/info/stuck.trashinfo`), exists(`${trash}/info/loose.trashinfo`)], [true, false]);
}));

// Root reads everything, so this only shows its worth for an ordinary user.
test('something unreadable does not hide the rest of the Trash', () => withFolder(root => {
    const trash = `${root}/Trash`;
    throwAway(trash, 'closed/inside');
    output(['chmod', '000', `${trash}/files/closed`]);
    try {
        assertEqual(trashCleaner({trash, loadConfig}).scan().findings[0].label, 'Trash (1 item)');
    } finally {
        output(['chmod', '755', `${trash}/files/closed`]);
    }
}));
