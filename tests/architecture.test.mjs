import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {ESLint} from 'eslint';

const eslint = new ESLint();

async function check(file, source, expectedRules) {
    const [result] = await eslint.lintText(source, {filePath: `extension/${file}`});
    assert.deepEqual(result.messages.map(message => message.ruleId), expectedRules, `${file}: ${source}`);
}

test('rules and use cases reject platform, adapter and UI dependencies', async () => {
    for (const [file, dependency] of [
        ['engine/domain/finding.js', '../app/scan.js'],
        ['engine/app/clean.js', '../adapters/git.js'],
        ['engine/app/scan.js', '../../ui/panel.js'],
        ['engine/cleaners/trash.js', '../adapters/folders.js'],
        ['engine/cleaners/images.js', '../cleaners.js'],
        ['engine/cleaners/caches.js', 'gi://GLib'],
        ['monitor/meters.js', './sources.js'],
        ['monitor/mood.js', 'system'],
        ['monitor/schedule.js', 'gi://Gio'],
        ['panel/advice.js', '../prefs.js'],
        ['panel/scanner.js', './engine.js'],
        ['panel/scanner.js', 'resource:///org/gnome/shell/ui/main.js'],
        ['ui/panel.js', 'gi://Gtk?version=4.0'],
        ['prefs.js', 'gi://St'],
        ['prefs/folders-page.js', 'resource:///org/gnome/shell/ui/main.js'],
    ])
        await check(file, `import '${dependency}';`, ['no-restricted-imports']);
});

test('re-exports and dynamic imports cannot bypass cleaner restrictions', async () => {
    await check('engine/cleaners/trash.js', "export * from '../adapters/folders.js';", ['no-restricted-imports']);
    await check('engine/cleaners/trash.js', "import('../adapters/folders.js');", ['no-restricted-syntax']);
});

test('inward dependencies and platform bindings remain available', async () => {
    for (const [file, dependency] of [
        ['engine/domain/settings.js', './paths.js'],
        ['engine/app/clean.js', './scan.js'],
        ['engine/cleaners/trash.js', '../domain/finding.js'],
        ['engine/cleaners.js', './adapters/git.js'],
        ['panel/scanner.js', './advice.js'],
        ['monitor/sources.js', 'gi://Gio'],
        ['ui/panel.js', 'gi://St'],
        ['prefs.js', 'gi://Gtk'],
    ])
        await check(file, `import '${dependency}';`, []);
});

// The files that `entry`, a path below extension/, loads into its process.
function loadedBy(entry) {
    const files = new Set([entry]);
    for (const file of files) {
        for (const [, path] of readFileSync(join('extension', file), 'utf8').matchAll(/from\s+'(\.[^']+)'/g))
            files.add(join(dirname(file), path));
    }
    return files;
}

test('each shipped file runs in the Shell, in preferences or in the engine', () => {
    const used = ['extension.js', 'prefs.js', 'engine/main.js'].flatMap(entry => [...loadedBy(entry)]);
    const shipped = readdirSync('extension', {recursive: true}).filter(file => file.endsWith('.js'));

    assert.deepEqual(shipped.filter(file => !used.includes(file)), []);
});

test('the Shell never loads the cleaners, and preferences never load the panel or the wolf', () => {
    const loads = (entry, folder) => [...loadedBy(entry)].filter(file => file.startsWith(folder));

    assert.deepEqual(['engine/app/', 'engine/cleaners'].flatMap(folder => loads('extension.js', folder)), []);
    assert.deepEqual(['ui/', 'wolf/'].flatMap(folder => loads('prefs.js', folder)), []);
});
