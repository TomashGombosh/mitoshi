// Which files the built app holds: what its entry points load, and nothing else.
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {trayIconFiles} from './icons.js';

export const root = new URL('../../../', import.meta.url);

// Each runs by itself: the app, its preload and its pages, the engine, and the
// helper the engine starts to run several programs at once.
const ENTRIES = ['desktop/app/main.js', 'desktop/app/preload.cjs', 'desktop/app/pages/page.js', 'desktop/app/pages/wolf.js',
    'desktop/engine/main.js', 'desktop/engine/together.js'];

const OTHERS = {
    'desktop/app/pages/': /\.(?:html|css)$/,
    'extension/wolf/': /\.png$/,
    'assets/': /^(?:design-tokens\.css|ARTWORK)$/,
};

/** The scripts an entry point loads, itself included. All imports are static: ESLint sees to that. */
function scripts() {
    const found = new Set();
    const packages = new Set();
    const add = name => {
        if (found.has(name))
            return;
        found.add(name);
        const source = readFileSync(new URL(name, root), 'utf8');
        for (const [, target] of source.matchAll(/^(?:import|export)\s(?:[^;]*?\sfrom\s)?'([^']+)';/gm)) {
            if (target.startsWith('.'))
                add(new URL(target, new URL(name, 'file:///')).pathname.slice(1));
            else if (!target.startsWith('node:') && target !== 'electron')
                packages.add(target);
        }
    };
    ENTRIES.forEach(add);
    return {files: [...found], packages: [...packages]};
}

/** @returns {{files: string[], packages: string[]}} paths from the root of the repository, and what to take from npm */
export function appFiles() {
    const {files, packages} = scripts();
    const others = Object.entries(OTHERS).flatMap(([folder, pattern]) =>
        readdirSync(new URL(folder, root)).filter(name => pattern.test(name)).map(name => `${folder}${name}`));
    const missing = [...files, ...others].filter(name => !existsSync(fileURLToPath(new URL(name, root))));
    if (missing.length > 0)
        throw new Error(`Missing: ${missing.join(', ')}`);
    // The icons are made from the artwork, by tools/icons.js.
    const icons = trayIconFiles().map(name => `desktop/app/icons/${name}`);
    return {files: ['LICENSE', ...files, ...others, ...icons].sort(), packages};
}
