// Makes the app's icons in desktop/app/icons/ from the artwork in assets/.
import {mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

import {drawShapes, fromPng, halve, shapesIn, toIcns, toIco, toPng} from './pictures.js';

const assets = new URL('../../../assets/', import.meta.url);
const icons = new URL('../icons/', import.meta.url);

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];
// What Windows asks for from 100% to 300% scaling.
const TRAY_SIZES = [16, 20, 24, 32, 40, 48];

const topBar = new URL('top-bar/', assets);
const ENDINGS = ['Template.png', 'Template@2x.png', '-dark.ico', '-light.ico'];

// One for each pose that has an icon in the top bar of GNOME.
const trayNames = () => readdirSync(topBar).filter(name => name.endsWith('-symbolic.svg'))
    .map(name => name.replace('-symbolic.svg', ''));

/** The names of the tray icons' files. */
export const trayIconFiles = () => trayNames().flatMap(name => ENDINGS.map(ending => `${name}${ending}`));

/** Every icon by its file name. */
export function appIcons() {
    const made = {};
    for (const name of trayNames()) {
        const source = readFileSync(new URL(`${name}-symbolic.svg`, topBar), 'utf8');
        const shapes = shapesIn(source.match(/ d="([^"]+)"/)[1]);
        const draw = (size, colour) => drawShapes(shapes, {grid: 16, size, colour});
        // macOS takes a file with this ending as a template, and the second for sharp displays.
        made[`${name}Template.png`] = toPng(draw(16, BLACK));
        made[`${name}Template@2x.png`] = toPng(draw(32, BLACK));
        made[`${name}-dark.ico`] = toIco(TRAY_SIZES.map(size => draw(size, BLACK)));
        made[`${name}-light.ico`] = toIco(TRAY_SIZES.map(size => draw(size, WHITE)));
    }
    const sizes = [fromPng(readFileSync(new URL('mitoshi-app.png', assets)))];
    while (sizes.at(-1).size > 16)
        sizes.push(halve(sizes.at(-1)));
    made['app.icns'] = toIcns(sizes);
    made['app.ico'] = toIco(sizes.filter(({size}) => size <= 256));
    return made;
}

export function writeIcons() {
    mkdirSync(icons, {recursive: true});
    for (const [name, data] of Object.entries(appIcons()))
        writeFileSync(new URL(name, icons), data);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    writeIcons();
