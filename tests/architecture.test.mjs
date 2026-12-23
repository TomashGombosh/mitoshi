import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {ESLint} from 'eslint';

const eslint = new ESLint();

async function check(file, source, expectedRules) {
    const [result] = await eslint.lintText(source, {filePath: file});
    assert.deepEqual(result.messages.map(message => message.ruleId), expectedRules, `${file}: ${source}`);
}

test('rules and use cases reject platform, adapter and UI dependencies', async () => {
    for (const [file, dependency] of [
        ['extension/engine/domain/finding.js', '../app/scan.js'],
        ['extension/engine/app/clean.js', '../adapters/git.js'],
        ['extension/engine/app/scan.js', '../../ui/panel.js'],
        ['extension/engine/cleaners/trash.js', '../adapters/folders.js'],
        ['extension/engine/cleaners/images.js', '../cleaners.js'],
        ['extension/engine/cleaners/caches.js', 'gi://GLib'],
        ['extension/engine/domain/paths.js', 'node:path'],
        ['extension/engine/app/clean.js', 'node:fs'],
        ['extension/engine/cleaners/trash.js', 'node:fs'],
        ['extension/engine/cleaners/trash.js', '../../../desktop/engine/adapters/folders.js'],
        ['extension/engine/cli.js', 'system'],
        ['extension/monitor/meters.js', './sources.js'],
        ['extension/monitor/mood.js', 'system'],
        ['extension/monitor/schedule.js', 'gi://Gio'],
        ['extension/panel/advice.js', '../prefs.js'],
        ['extension/panel/scanner.js', './engine.js'],
        ['extension/panel/scanner.js', 'resource:///org/gnome/shell/ui/main.js'],
        ['extension/ui/panel.js', 'gi://Gtk?version=4.0'],
        ['extension/prefs.js', 'gi://St'],
        ['extension/prefs/folders-page.js', 'resource:///org/gnome/shell/ui/main.js'],
    ])
        await check(file, `import '${dependency}';`, ['no-restricted-imports']);
});

test('re-exports and dynamic imports cannot bypass cleaner restrictions', async () => {
    await check('extension/engine/cleaners/trash.js', "export * from '../adapters/folders.js';", ['no-restricted-imports']);
    await check('extension/engine/cleaners/trash.js', "import('../adapters/folders.js');", ['no-restricted-syntax']);
});

test('inward dependencies and platform bindings remain available', async () => {
    for (const [file, dependency] of [
        ['extension/engine/domain/settings.js', './paths.js'],
        ['extension/engine/app/clean.js', './scan.js'],
        ['extension/engine/cleaners/trash.js', '../domain/finding.js'],
        ['extension/engine/cleaners.js', './adapters/git.js'],
        ['extension/panel/scanner.js', './advice.js'],
        ['extension/monitor/sources.js', 'gi://Gio'],
        ['extension/ui/panel.js', 'gi://St'],
        ['extension/prefs.js', 'gi://Gtk'],
    ])
        await check(file, `import '${dependency}';`, []);
});

test('the Node.js engine takes only what runs anywhere from the extension', async () => {
    for (const [file, dependency] of [
        ['desktop/engine/main.js', 'gi://Gio'],
        ['desktop/engine/main.js', '../../extension/engine/cleaners.js'],
        ['desktop/engine/cleaners.js', '../../extension/engine/adapters/git.js'],
        ['desktop/engine/adapters/config.js', '../../../extension/engine/adapters/config.js'],
        ['desktop/engine/adapters/folders.js', '../systems/linux.js'],
        ['desktop/engine/adapters/run.js', '../system.js'],
        ['tests/engine/trash.test.js', 'gi://GLib'],
        ['tests/engine/trash.test.js', 'node:fs'],
        ['tests/engine/trash.test.js', '../../extension/engine/adapters/folders.js'],
        ['tests/engine/trash.test.js', '../../desktop/engine/cleaners.js'],
    ])
        await check(file, `import '${dependency}';`, ['no-restricted-imports']);
    for (const [file, dependency] of [
        ['desktop/engine/main.js', '../../extension/engine/cli.js'],
        ['desktop/engine/cleaners.js', '../../extension/engine/cleaners/trash.js'],
        ['desktop/engine/adapters/folders.js', 'node:fs'],
        ['desktop/engine/adapters/config.js', '../../../extension/engine/domain/settings.js'],
        ['desktop/engine/systems/linux/processes.js', '../../adapters/parallel.js'],
        ['tests/engine/trash.test.js', '../engine-under-test.js'],
        ['tests/engine/trash.test.js', '../../extension/engine/app/clean.js'],
    ])
        await check(file, `import '${dependency}';`, []);
});

test('the desktop app shares the modules that decide, and nothing else of the extension', async () => {
    for (const [file, dependency] of [
        // Only GNOME can run these.
        ['desktop/app/app.js', 'gi://Gio'],
        ['desktop/app/app.js', '../../extension/extension.js'],
        ['desktop/app/core/panel.js', '../../../extension/ui/panel.js'],
        ['desktop/app/core/panel.js', '../../../extension/panel/engine.js'],
        ['desktop/app/core/readings.js', '../../../extension/monitor/sources.js'],
        ['desktop/app/core/settings.js', '../../../extension/engine/adapters/settings-file.js'],
        ['desktop/app/shell/wolf-window.js', '../../../extension/wolf/wolf.js'],
        // The engine is a program of its own: the app decides nothing about removals.
        ['desktop/app/core/panel.js', '../../../extension/engine/app/clean.js'],
        ['desktop/app/core/panel.js', '../../../extension/engine/cleaners/trash.js'],
        ['desktop/app/app.js', '../engine/cleaners.js'],
        ['desktop/app/main.js', '../engine/main.js'],
        ['desktop/app/core/engine.js', '../../engine/system.js'],
        // What decides runs without Electron, so Node.js can test it.
        ['desktop/app/core/panel.js', 'electron'],
        ['desktop/app/core/preferences.js', '@napi-rs/keyring'],
        ['desktop/app/core/panel.js', '../shell/panel-window.js'],
        ['desktop/app/core/panel-view.js', '../pages/draw.js'],
        // A page draws what it is told, and can reach nothing that decides.
        ['desktop/app/pages/page.js', '../core/panel.js'],
        ['desktop/app/pages/page.js', 'electron'],
        ['desktop/app/pages/page.js', 'node:fs'],
        ['desktop/app/pages/wolf.js', '../../../extension/panel/advice.js'],
        // And the shared modules stay free of both platforms.
        ['extension/panel/explanations.js', 'gi://Soup'],
        ['extension/panel/explanations.js', './provider.js'],
        ['extension/wolf/motion.js', 'gi://Clutter'],
        ['extension/wolf/motion.js', './wolf.js'],
        ['desktop/engine/main.js', '../app/core/engine.js'],
    ])
        await check(file, `import '${dependency}';`, ['no-restricted-imports']);
    for (const [file, dependency] of [
        ['desktop/app/core/panel.js', '../../../extension/panel/advice.js'],
        ['desktop/app/core/panel.js', '../../../extension/panel/scanner.js'],
        ['desktop/app/core/explain.js', '../../../extension/panel/explanations.js'],
        ['desktop/app/core/notices.js', '../../../extension/monitor/mood.js'],
        ['desktop/app/core/readings.js', '../../../extension/monitor/meters.js'],
        ['desktop/app/core/background.js', '../../../extension/monitor/schedule.js'],
        ['desktop/app/core/preferences.js', '../../../extension/engine/domain/settings.js'],
        ['desktop/app/core/settings.js', '../../engine/adapters/config.js'],
        ['desktop/app/core/files.js', 'node:fs'],
        ['desktop/app/shell/wolf-window.js', '../../../extension/engine/domain/settings.js'],
        ['desktop/app/shell/tray.js', 'electron'],
        ['desktop/app/shell/keys.js', '@napi-rs/keyring'],
        ['desktop/app/app.js', './core/panel.js'],
        ['desktop/app/pages/wolf.js', '../../../extension/wolf/motion.js'],
        ['desktop/app/pages/page.js', './draw.js'],
        ['extension/panel/explanations.js', './advice.js'],
    ])
        await check(file, `import '${dependency}';`, []);
});

test('a page has the browser around it, not Node.js or GNOME', async () => {
    for (const name of ['process', 'require', 'Buffer', 'imports', 'logError'])
        await check('desktop/app/pages/page.js', `${name}();`, ['no-undef']);
    await check('desktop/app/pages/page.js', 'document.createElement("p");', []);
    await check('desktop/app/core/panel.js', 'document.createElement("p");', ['no-undef']);
    await check('desktop/app/shell/tray.js', 'document.createElement("p");', ['no-undef']);
});

test('shared code uses no function that only GJS has', async () => {
    for (const file of ['domain/finding.js', 'app/scan.js', 'cleaners/trash.js'])
        await check(`extension/engine/${file}`, 'print(1);', ['no-undef']);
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
