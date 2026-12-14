import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {openPaths, processCommands, processPaths} from '../../extension/engine/adapters/processes.js';
import {clean} from '../../extension/engine/app/clean.js';
import {cacheCleaner} from '../../extension/engine/cleaners/caches.js';
import {isNpmWriting} from '../../extension/engine/domain/commands.js';
import {withFolder, withProcess, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const usedPaths = () => [...processPaths(), ...openPaths()];

function cleanerFor(home, {ignore = [], commands = () => []} = {}) {
    return cacheCleaner({home, loadConfig: () => ({ignore}), usedPaths, processCommands: commands});
}

function addCaches(home) {
    write(`${home}/.gradle/caches/modules/library.jar`, 'x');
    write(`${home}/.gradle/wrapper/dists/gradle.zip`, 'x');
    write(`${home}/.gradle/gradle.properties`, 'token=1');
    write(`${home}/.npm/_cacache/content`, 'x');
    write(`${home}/.npm/_logs/debug.log`, 'x');
}

const blockers = cleaner => Object.fromEntries(cleaner.scan().findings.map(item => [item.label, item.blockers]));

test('the caches are removed and their neighbours stay', () => withFolder(async home => {
    addCaches(home);
    const cleaner = cleanerFor(home);
    const {findings} = cleaner.scan();
    assertEqual(findings.map(item => item.label), ['Gradle cache', 'Gradle distributions', 'npm cache']);

    const report = await clean([cleaner], findings.map(item => item.id));

    assertEqual([report.removed.length, report.skipped], [3, []]);
    assertEqual(['.gradle/caches', '.gradle/wrapper/dists', '.npm/_cacache'].some(
        folder => exists(`${home}/${folder}`)), false);
    assertEqual(exists(`${home}/.gradle/gradle.properties`), true);
    assertEqual(exists(`${home}/.npm/_logs/debug.log`), true);
}));

test('an ignored cache, or one behind a link, is not offered', () => withFolder(home => {
    write(`${home}/elsewhere/content`, 'x');
    write(`${home}/.gradle/caches/library.jar`, 'x');
    GLib.mkdir_with_parents(`${home}/.npm`, 0o755);
    Gio.File.new_for_path(`${home}/.npm/_cacache`).make_symbolic_link(`${home}/elsewhere`, null);

    assertEqual(cleanerFor(home, {ignore: [`${home}/.gradle`]}).scan(), {findings: [], errors: []});
}));

test('a running Gradle or an open file keeps a cache', () => withFolder(async home => {
    addCaches(home);
    const cleaner = cleanerFor(home);
    const finding = cleaner.scan().findings[0];

    await withProcess(['sleep', '60'], {cwd: `${home}/.gradle`}, () => {
        assertEqual(blockers(cleaner), {
            'Gradle cache': ['in use'], 'Gradle distributions': ['in use'], 'npm cache': [],
        });
        assertEqual(cleaner.remove(finding), {removed: false, reason: 'in use'});
    });
    await withProcess(['sleep', '60'], {stdin: `${home}/.npm/_cacache/content`}, () =>
        assertEqual(blockers(cleaner)['npm cache'], ['in use']));
    assertEqual(exists(`${home}/.gradle/caches`), true);
}));

test('an npm that is installing keeps its cache', () => withFolder(async home => {
    addCaches(home);
    const cleaner = cleanerFor(home, {commands: processCommands});

    // bash renames the program it starts, as npm renames itself.
    await withProcess(['bash', '-c', 'exec -a "npm ci" sleep 60'], {}, pid => {
        const started = () => String.fromCharCode(...GLib.file_get_contents(`/proc/${pid}/cmdline`)[1])
            .startsWith('npm ci');
        for (let tries = 0; !started() && tries < 500; tries++)
            GLib.usleep(10000);

        assertEqual(blockers(cleaner)['npm cache'], ['in use']);
    });
}));

test('only npm commands that fill the cache count', () => {
    const writing = [['npm ci'], ['npm install left-pad'], ['npm --no-audit i'],
        ['node', '/usr/lib/node_modules/npm/bin/npm-cli.js', 'update']];
    const idle = [['npm exec some-server'], ['npm run install-hooks'], ['npm test'], ['pnpm', 'install'],
        ['node', 'server.js', 'install'], ['bash', '-c', 'echo npm cache'], ['sh', '-c', 'cd app && npm install'], []];

    assertEqual(writing.map(isNpmWriting), writing.map(() => true));
    assertEqual(idle.map(isNpmWriting), idle.map(() => false));
});
