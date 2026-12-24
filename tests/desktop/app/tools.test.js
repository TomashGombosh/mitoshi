// The icons made from the artwork, and what goes into a build.
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {appFiles, root} from '../../../desktop/app/tools/files.js';
import {appIcons, trayIconFiles} from '../../../desktop/app/tools/icons.js';
import {drawShapes, fromPng, halve, shapesIn, toIcns, toIco, toPng} from '../../../desktop/app/tools/pictures.js';

const alphaAt = ({size, pixels}, x, y) => pixels[(y * size + x) * 4 + 3];
const SQUARE = shapesIn('M4 4H12V12H4Z');

test('a path of straight lines is filled where it is, with soft edges only at its border', () => {
    const drawn = drawShapes(SQUARE, {grid: 16, size: 16, colour: [1, 2, 3]});
    assert.deepEqual([alphaAt(drawn, 3, 3), alphaAt(drawn, 4, 4), alphaAt(drawn, 11, 11), alphaAt(drawn, 12, 12)], [0, 255, 255, 0]);
    assert.deepEqual([...drawn.pixels.subarray(0, 3)], [1, 2, 3]);

    // Drawn smaller, an edge that falls inside a pixel covers part of it.
    const small = drawShapes(SQUARE, {grid: 16, size: 10, colour: [0, 0, 0]});
    assert.ok(alphaAt(small, 2, 5) > 0 && alphaAt(small, 2, 5) < 255, String(alphaAt(small, 2, 5)));
    assert.equal(alphaAt(small, 5, 5), 255);
});

test('a hole in a shape stays open', () => {
    const ring = drawShapes(shapesIn('M2 2H14V14H2Z M6 6V10H10V6Z'), {grid: 16, size: 16, colour: [0, 0, 0]});
    assert.deepEqual([alphaAt(ring, 3, 3), alphaAt(ring, 8, 8), alphaAt(ring, 12, 12)], [255, 0, 255]);
});

test('a path with curves or steps from where it is gets refused, rather than drawn wrong', () => {
    assert.throws(() => shapesIn('M4 4C1 1 2 2 3 3Z'), /Only straight lines can be drawn, not C/);
    assert.throws(() => shapesIn('M4 4h8v8H4z'), /not h/);
});

test('a PNG that is written can be read back as it was', () => {
    const drawn = drawShapes(SQUARE, {grid: 16, size: 32, colour: [10, 20, 30]});
    const read = fromPng(toPng(drawn));
    assert.equal(read.size, 32);
    assert.deepEqual(read.pixels, drawn.pixels);
    assert.throws(() => fromPng(Buffer.from('not a picture')));
});

test('halving averages the colour of what is there, not of what is clear', () => {
    const pixels = Buffer.from([200, 100, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual([...halve({size: 2, pixels}).pixels], [200, 100, 0, 64]);
});

test('an ICO and an ICNS list every size they hold', () => {
    const pictures = [16, 32, 48].map(size => drawShapes(SQUARE, {grid: 16, size, colour: [0, 0, 0]}));
    const ico = toIco(pictures);
    assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 3]);
    assert.deepEqual([0, 1, 2].map(index => ico[6 + index * 16]), [16, 32, 48]);
    // Each entry says where its picture is, and the last one ends the file.
    const last = 6 + 2 * 16;
    assert.equal(ico.readUInt32LE(last + 8) + ico.readUInt32LE(last + 12), ico.length);

    const grey = size => ({size, pixels: Buffer.alloc(size * size * 4, 128)});
    const icns = toIcns([512, 256, 128, 64, 32, 16].map(grey));
    assert.equal(icns.toString('latin1', 0, 4), 'icns');
    assert.equal(icns.readUInt32BE(4), icns.length);
    const kinds = [];
    for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4))
        kinds.push(icns.toString('latin1', at, at + 4));
    // The two smallest as macOS packs them, the others as PNG, each also for sharp displays.
    assert.deepEqual(kinds.sort(), ['ic04', 'ic05', 'ic07', 'ic08', 'ic09', 'ic11', 'ic12', 'ic13', 'ic14']);
    assert.throws(() => toIcns([grey(20)]), /no place for a picture of 20/);
});

test('there is a tray icon for each pose the top bar of GNOME has one for, for macOS and both taskbars of Windows', () => {
    const icons = appIcons();
    assert.deepEqual(Object.keys(icons).sort(), [...trayIconFiles(), 'app.icns', 'app.ico'].sort());
    assert.deepEqual(trayIconFiles().filter(name => name.endsWith('Template.png')).sort(),
        ['mitoshi-guardTemplate.png', 'mitoshi-howlTemplate.png', 'mitoshi-patrolTemplate.png', 'mitoshiTemplate.png']);

    // macOS colours a template itself: it is black, and its shape is in how clear it is.
    for (const [name, size] of [['mitoshiTemplate.png', 16], ['mitoshiTemplate@2x.png', 32]]) {
        const picture = fromPng(icons[name]);
        assert.equal(picture.size, size);
        const alphas = [];
        for (let at = 0; at < picture.pixels.length; at += 4) {
            assert.deepEqual([...picture.pixels.subarray(at, at + 3)], [0, 0, 0]);
            alphas.push(picture.pixels[at + 3]);
        }
        const covered = alphas.filter(alpha => alpha > 127).length / alphas.length;
        assert.ok(covered > 0.15 && covered < 0.85, `${name} covers ${covered}`);
    }
    // The poses differ.
    assert.notDeepEqual(icons['mitoshiTemplate.png'], icons['mitoshi-howlTemplate.png']);
    assert.notDeepEqual(icons['mitoshi-dark.ico'], icons['mitoshi-light.ico']);
});

test('a build holds the app, the engine and what they share, and nothing else', () => {
    const {files, packages} = appFiles();
    const missing = files.filter(file => !file.startsWith('desktop/app/icons/') && !existsSync(fileURLToPath(new URL(file, root))));
    assert.deepEqual(missing, []);
    assert.deepEqual(packages, ['@napi-rs/keyring']);

    for (const needed of ['LICENSE', 'assets/ARTWORK', 'assets/design-tokens.css', 'desktop/app/main.js', 'desktop/app/preload.cjs',
        'desktop/app/pages/panel.html', 'desktop/app/pages/wolf.js', 'desktop/app/icons/mitoshiTemplate.png',
        'desktop/app/icons/mitoshi-howl-dark.ico', 'desktop/engine/main.js', 'desktop/engine/together.js',
        'extension/engine/app/clean.js', 'extension/engine/domain/paths.js', 'extension/panel/advice.js',
        'extension/wolf/motion.js', 'extension/wolf/mitoshi-watch-base.png', 'extension/wolf/mitoshi-howl.png'])
        assert.ok(files.includes(needed), needed);

    // Nothing that only GNOME can run, no tests, no tools and no packages for development.
    const unwanted = files.filter(file => /^(?:tests|docs|scripts|helper|\.github)\//.test(file) ||
        /^extension\/(?:extension|prefs)\.js$|^extension\/(?:ui|prefs|icons)\/|^extension\/engine\/adapters\//.test(file) ||
        /^desktop\/app\/(?:tools|node_modules|dist)\//.test(file) || /package(?:-lock)?\.json$/.test(file));
    assert.deepEqual(unwanted, []);
    for (const file of files.filter(name => name.endsWith('.js'))) {
        const text = readFileSync(new URL(file, root), 'utf8');
        assert.doesNotMatch(text, /from 'gi:\/\/|from 'resource:\/\//, file);
    }
});
