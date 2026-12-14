import GLib from 'gi://GLib';

import {clean} from '../../extension/engine/app/clean.js';
import {largeFolderCleaner} from '../../extension/engine/cleaners/large-folders.js';
import {largeFolders, outermost, withinLevels, withoutFolders} from '../../extension/engine/domain/large-folders.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const MEGABYTE = 1024 * 1024;

test('the deepest big folder is the one shown', () => {
    const folders = [['', 100], ['/a', 60], ['/a/b', 55], ['/a-b', 20], ['/c', 30], ['/c/d', 5]]
        .map(([path, sizeBytes]) => ({path: `/home${path}`, sizeBytes}));

    assertEqual(largeFolders(folders, '/home', 10).map(folder => folder.path),
        ['/home/a/b', '/home/c', '/home/a-b']);
});

test('excluded folders are taken off the folders that hold them, once', () => {
    const folder = (path, sizeBytes) => ({path, sizeBytes});
    assertEqual(outermost(['/h/a/b', '/h/a', '/h/a', '/h/ab']), ['/h/a', '/h/ab']);
    assertEqual(withoutFolders(
        [folder('/h', 100), folder('/h/a', 60), folder('/h/a/b', 50), folder('/h/c', 40)],
        [folder('/h/a/b', 50)]),
    [folder('/h', 50), folder('/h/a', 10), folder('/h/c', 40)]);
    assertEqual(withinLevels(['/h', '/h/a', '/h/a/b', '/h/a/b/c'].map(path => folder(path, 1)), '/h', 2)
        .map(one => one.path), ['/h', '/h/a', '/h/a/b']);
});

test('large folders are reported, without what is covered, chosen or ignored', () => withFolder(async home => {
    const big = 'x'.repeat(2 * MEGABYTE);
    for (const folder of ['videos', 'models/llm', 'code[1]/build', 'private', '.cache/covered', 'small',
        'photos/2026/summer', 'tools/share/store', 'deep/x/y/z'])
        write(`${home}/${folder}/file`, folder === 'small' ? 'x' : big);
    const cleaner = largeFolderCleaner({
        home,
        loadConfig: () => ({projectFolders: [`${home}/code[1]`], ignore: [`${home}/private`]}),
        // Three and four levels down: measured by the same walk, and apart.
        covered: [`${home}/.cache/covered`, `${home}/tools/share/store`, `${home}/deep/x/y/z`],
        thresholdBytes: MEGABYTE,
    });
    const {findings, errors} = cleaner.scan();

    assertEqual(errors, []);
    assertEqual(findings.map(item => [item.label, item.kind]).sort(),
        [['~/models/llm', 'report'], ['~/photos/2026', 'report'], ['~/videos', 'report']]);

    const report = await clean([cleaner], findings.map(item => item.id));

    assertEqual(report.removed, []);
    assertEqual(report.skipped.map(item => item.reason),
        findings.map(() => 'Mitoshi only reports this, it never removes it'));
    assertEqual(GLib.file_test(`${home}/videos/file`, GLib.FileTest.EXISTS), true);
}));
