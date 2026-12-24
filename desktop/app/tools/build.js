// Builds the app for the computer it runs on, into dist/. It is not signed: macOS and
// Windows warn before they open it.
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {packager} from '@electron/packager';

import {appFiles, root} from './files.js';
import {writeIcons} from './icons.js';

const here = name => fileURLToPath(new URL(name, import.meta.url));
const {name, productName, version, description, license, type, devDependencies} =
    JSON.parse(readFileSync(here('../package.json'), 'utf8'));

// A package and the part of it that is made for this system, which npm puts beside it.
function packageFolders(target) {
    const folder = dirname(createRequire(import.meta.url).resolve(`${target}/package.json`));
    const start = `${target.split('/')[1]}-`;
    return [folder, ...readdirSync(dirname(folder)).filter(other => other.startsWith(start))
        .map(other => join(dirname(folder), other))];
}

writeIcons();
const source = mkdtempSync(join(tmpdir(), 'mitoshi-build-'));
try {
    const {files, packages} = appFiles();
    // As in the repository, so that every import finds its file.
    for (const file of files)
        cpSync(fileURLToPath(new URL(file, root)), join(source, file));
    for (const folder of packages.flatMap(packageFolders))
        cpSync(folder, join(source, 'node_modules', folder.split(/[\\/]node_modules[\\/]/).at(-1)), {recursive: true});
    writeFileSync(join(source, 'package.json'), `${JSON.stringify(
        {name, productName, version, description, license, type, main: 'desktop/app/main.js'}, null, 2)}\n`);

    const [built] = await packager({
        dir: source,
        out: fileURLToPath(new URL('dist/', root)),
        overwrite: true,
        platform: process.platform,
        arch: process.arch,
        electronVersion: devDependencies.electron,
        name: productName,
        icon: here(process.platform === 'darwin' ? '../icons/app.icns' : '../icons/app.ico'),
        // The engine and the keyring's native part have to be files of their own.
        asar: false,
        prune: false,
        appBundleId: 'io.github.tomashgombosh.Mitoshi',
        appCategoryType: 'public.app-category.utilities',
        // Lives in the menu bar: no place in the Dock or the app switcher.
        extendInfo: {LSUIElement: true},
        win32metadata: {CompanyName: 'Mitoshi contributors', FileDescription: productName},
    });
    if (process.platform === 'darwin') {
        // Apple silicon starts nothing without a signature that fits. This one names nobody.
        const app = join(built, `${productName}.app`);
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], {stdio: 'inherit'});
        execFileSync('codesign', ['--verify', '--deep', '--strict', app], {stdio: 'inherit'});
    }
    console.log(built);
} finally {
    rmSync(source, {recursive: true, force: true});
}
