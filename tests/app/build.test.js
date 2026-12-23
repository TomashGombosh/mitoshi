// Looks at the app that `npm run build` made, and starts it as a user would have it:
// with the engine and the keyring inside it, and a home folder of its own.
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import process from 'node:process';
import {after, test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';

import {placesOn} from '../../desktop/app/core/places.js';
import {appFiles} from '../../desktop/app/tools/files.js';
import {temporaryHome} from './home.js';

const built = fileURLToPath(new URL(`../../dist/Mitoshi-${process.platform}-${process.arch}/`, import.meta.url));
const [programName, resourcesName] = process.platform === 'darwin'
    ? ['Mitoshi.app/Contents/MacOS/Mitoshi', 'Mitoshi.app/Contents/Resources/app']
    : [process.platform === 'win32' ? 'Mitoshi.exe' : 'Mitoshi', 'resources/app'];
const program = join(built, programName);
const resources = join(built, resourcesName);

const {home, env, remove} = temporaryHome();
after(remove);
const places = placesOn(process.platform, env, home);

// The app's own Node.js, as the app starts the engine with it.
const asNode = (args, more = {}) => spawnSync(program, args,
    {env: {...env, ...more, ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1'}, encoding: 'utf8', timeout: 60_000});

async function until(check, what, seconds = 30) {
    for (let waited = 0; waited < seconds * 10; waited++) {
        const value = check();
        if (value)
            return value;
        await wait(100);
    }
    throw new Error(`Waited ${seconds} seconds for ${what}`);
}

test('the build holds the files the app needs, where it looks for them', () => {
    const {files, packages} = appFiles();
    assert.deepEqual(files.filter(file => !existsSync(join(resources, file))), []);
    for (const name of packages)
        assert.ok(existsSync(join(resources, 'node_modules', name, 'package.json')), name);
    assert.equal(JSON.parse(readFileSync(join(resources, 'package.json'), 'utf8')).main, 'desktop/app/main.js');
    for (const unwanted of ['tests', 'docs', 'desktop/app/tools', 'desktop/app/node_modules', 'extension/extension.js'])
        assert.equal(existsSync(join(resources, unwanted)), false, unwanted);
});

test('on macOS it lives in the menu bar only, and its signature fits', {skip: process.platform !== 'darwin'}, () => {
    const plist = join(built, 'Mitoshi.app/Contents/Info.plist');
    const value = name => execFileSync('plutil', ['-extract', name, 'raw', plist], {encoding: 'utf8'}).trim();
    assert.equal(value('LSUIElement'), 'true');
    assert.equal(value('CFBundleIdentifier'), 'io.github.tomashgombosh.Mitoshi');
    execFileSync('codesign', ['--verify', '--deep', '--strict', join(built, 'Mitoshi.app')]);
});

test('the engine runs from the build, with the Node.js inside the app', () => {
    const {status, stdout, stderr} = asNode([join(resources, 'desktop/engine/main.js'), 'scan']);
    if (process.platform === 'linux') {
        assert.equal(status, 0, stderr);
        assert.ok(Array.isArray(JSON.parse(stdout).findings), stdout);
    } else {
        // Until #62 and #63 it says so, and looks at nothing.
        assert.equal(status, 2, stderr);
        assert.match(stderr, new RegExp(`cannot check a computer with ${process.platform} yet`));
        assert.equal(stdout, '');
    }
});

test('the place for API keys loads from the build', () => {
    const keys = pathToFileURL(join(resources, 'desktop/app/shell/keys.js')).href;
    // On a computer of its own a key is saved, read and removed again. Not on anyone's own.
    const roundTrip = process.env.MITOSHI_TEST_KEYS === '1';
    // macOS finds the Keychain through the home folder, and the temporary one has none.
    const {status, stdout, stderr} = asNode(['-e', `
        import(${JSON.stringify(keys)}).then(async ({keys}) => {
            const result = {place: keys.place};
            if (${roundTrip}) {
                const name = 'mitoshi-test-' + process.pid;
                await keys.store(name, 'a stand-in');
                result.read = await keys.lookup(name);
                await keys.clear(name);
                result.after = await keys.lookup(name) ?? null;
            }
            console.log(JSON.stringify(result));
        }).catch(error => {
            console.error(error);
            process.exitCode = 1;
        });`], roundTrip ? {HOME: process.env.HOME} : {});
    assert.equal(status, 0, stderr);
    assert.deepEqual(JSON.parse(stdout), {
        place: process.platform === 'win32' ? 'Credential Manager' : 'the Keychain',
        ...roundTrip && {read: 'a stand-in', after: null},
    });
});

test('the app starts, and started again it opens its panel and asks its engine', async () => {
    const said = [];
    const start = () => {
        const child = spawn(program, [], {env, stdio: ['ignore', 'pipe', 'pipe']});
        for (const stream of [child.stdout, child.stderr])
            stream.setEncoding('utf8').on('data', part => said.push(part));
        child.ended = new Promise(resolve => child.on('close', (status, signal) => resolve({status, signal})));
        return child;
    };
    const app = start();
    let ended = null;
    app.ended.then(end => {
        ended = end;
    });
    try {
        // Where its browser keeps things: there once the app has taken its place.
        await until(() => ended || existsSync(places.browser), 'the app to start');
        assert.equal(ended, null, said.join(''));

        // Started a second time, it leaves at once and the first opens its panel. That
        // looks for files, and the answer is kept. Again, in case the first was not ready.
        for (let tries = 0; tries < 5 && !existsSync(places.lastScan); tries++) {
            await wait(2000);
            assert.deepEqual(await start().ended, {status: 0, signal: null}, said.join(''));
            await until(() => ended || existsSync(places.lastScan), 'the scan', 8).catch(() => {});
        }
        assert.equal(ended, null, said.join(''));
        const {failure, lines} = JSON.parse(readFileSync(places.lastScan, 'utf8'));
        if (process.platform === 'linux')
            assert.equal(failure, null);
        else
            assert.match(failure, new RegExp(`cannot check a computer with ${process.platform} yet`));
        assert.ok(Array.isArray(lines));
        // Nothing of it outside the home folder it was given.
        assert.ok(places.lastScan.startsWith(home) && places.settings.startsWith(home));
    } finally {
        app.kill();
        const end = await Promise.race([app.ended, wait(15_000).then(() => null)]);
        if (end === null)
            app.kill('SIGKILL');
        // Asked to end, it quits by itself. Windows ends it without asking.
        if (process.platform !== 'win32')
            assert.deepEqual(end, {status: 0, signal: null}, said.join(''));
    }
});
