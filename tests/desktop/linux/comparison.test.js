// The two engines, asked about the same folders, give the same answers.
import assert from 'node:assert/strict';
import {chmodSync, linkSync, mkdirSync, symlinkSync, utimesSync} from 'node:fs';
import process from 'node:process';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';

import * as folders from '../../../desktop/engine/adapters/folders.js';
import * as git from '../../../desktop/engine/adapters/git.js';
import * as identity from '../../../desktop/engine/adapters/identity.js';
import * as repositories from '../../../desktop/engine/adapters/repositories.js';
import {output, start} from '../../../desktop/engine/adapters/run.js';
import * as size from '../../../desktop/engine/adapters/size.js';
import {exists, fakePodman, link, makeFolder, withFolder, withProcess, withRepository, write, writeProgram}
    from '../../fixture.js';
import {fileFrom} from '../../platform.js';
import {probe} from './probe.js';

const from = path => fileFrom(import.meta.url, `../../../${path}`);
const ENGINES = {
    gjs: ['gjs', '-m', from('extension/engine/main.js')],
    node: [process.execPath, from('desktop/engine/main.js')],
};
const BIG = 'x'.repeat(300000);

test('the adapters agree about files, folders and links of every kind', () => withFolder(async root => {
    for (const path of [
        'app/file', 'app/inner/file', 'app/node_modules/lib/build/x', 'app/build/x', 'app/.git/build/x',
        'app/vendor/tool/.git', 'infra/.terraform/providers/x', 'infra/.terraform/modules/build/x',
        'real/inner/file', 'real/.git/config', 'dated/file', 'dated/.git/index', 'closed/inner/build/x',
        'a/b/c/deep/.git/x', 'a/b/c/d/deeper/.git/x', '.hidden/.git/x', 'app/two\nlines/build/x',
    ])
        write(`${root}/${path}`, BIG);
    link(`${root}/linked`, `${root}/real`);
    link(`${root}/dangling`, `${root}/real/gone`);
    symlinkSync('linked/../gone', `${root}/up`);
    linkSync(`${root}/real/inner/file`, `${root}/real/inner/again`);
    utimesSync(`${root}/dated/file`, 1000000000.5, 1000000000.5);
    chmodSync(`${root}/closed`, 0);
    try {
        const url = path => JSON.stringify(pathToFileURL(from(path)).href);
        const modules = {folders, size, git, repositories, identity};
        write(`${root}/../${root.split('/').at(-1)}.js`, [
            ...Object.keys(modules).map(name =>
                `import * as ${name} from ${url(`extension/engine/adapters/${name}.js`)};`),
            `import {probe} from ${url('tests/desktop/linux/probe.js')};`,
            `print(JSON.stringify(probe({${Object.keys(modules)}}, ${JSON.stringify(root)})));`,
        ].join('\n'));

        const expected = JSON.parse(output(['gjs', '-m', `${root}.js`]));

        assert.deepEqual(JSON.parse(JSON.stringify(probe(modules, root))), expected);
    } finally {
        output(['rm', '-f', '--', `${root}.js`]);
        chmodSync(`${root}/closed`, 0o755);
    }
}));

/** A home folder with something for every check. */
function fillHome(repo) {
    const home = repo.root;
    const podman = fakePodman(`${home}/bin`);
    podman.set('images.json', [{Id: 'a'.repeat(64), Names: ['docker.io/library/node:24'], Containers: 0}]);
    podman.set('df.json', [{Type: 'Images', RawSize: 900000, RawReclaimable: 600000}]);
    write(`${home}/volumes/data/file`, BIG);
    podman.set('volumes.json', [{Name: 'data', Mountpoint: `${home}/volumes/data`, CreatedAt: '2024-01-01T00:00:00Z'}]);
    writeProgram(`${home}/bin/snap`, `#!/bin/sh
printf '%s\\n' 'Name Version Rev Tracking Publisher Notes' 'core22 1 1748 latest/stable canonical disabled' \\
    'core22 2 1800 latest/stable canonical -'
`);
    write(`${home}/system/var/lib/snapd/snaps/core22_1748.snap`, BIG);
    write(`${home}/system/var/cache/apt/archives/tool_1_amd64.deb`, BIG);

    const old = new Date('2024-01-01T00:00:00Z');
    repo.addMergedWorktree('finished');
    write(`${repo.addMergedWorktree('secrets')}/.env.local`, 'x');
    write(`${repo.addMergedWorktree('changed')}/new.txt`, 'x');
    repo.addWorktree('empty');
    repo.commit(repo.addWorktree('unmerged'), 'work.txt');
    makeFolder(`${repo.addMergedWorktree('nested')}/vendor/tool/.git`);
    repo.addMergedWorktree('busy');
    repo.addMergedWorktree('kept');
    write(`${repo.app}/.gitignore`, 'node_modules\nbuild\n.terraform\n');
    write(`${repo.app}/package.json`, '{}');
    write(`${repo.app}/node_modules/lib/index.js`, BIG);
    write(`${repo.app}/infra/main.tf`, 'x');
    write(`${repo.app}/infra/.terraform/providers/registry/plugin`, BIG);
    output(['find', repo.app, '-type', 'f', '-exec', 'touch', '--date', old.toISOString(), '{}', '+']);

    for (const path of ['.npm/_cacache/content', '.gradle/caches/8/jar', '.gradle/wrapper/dists/gradle-8.0-bin/x/ok',
        '.android/avd/Pixel.avd/userdata.img', '.android/avd/Tablet.avd/userdata.img', 'videos/film'])
        write(`${home}/${path}`, BIG);
    linkSync(`${home}/.npm/_cacache/content`, `${home}/.npm/_cacache/again`);
    for (const name of ['Pixel', 'Tablet']) {
        write(`${home}/.android/avd/${name}.ini`, `path=${home}/.android/avd/${name}.avd\n`);
        write(`${home}/.android/avd/${name}.avd/config.ini`, `avd.ini.displayname=${name}\n`);
    }
    write(`${home}/.local/share/Trash/files/old.txt`, BIG);
    write(`${home}/.local/share/Trash/info/old.txt.trashinfo`, '[Trash Info]\nPath=old.txt\n');
    link(`${home}/.local/share/Trash/files/link`, repo.app);
    write(`${home}/.local/share/Trash/info/link.trashinfo`, '[Trash Info]\nPath=link\n');
    makeFolder(`${home}/Dokumente/notes/.git`);
    write(`${home}/.config/user-dirs.dirs`, 'XDG_DOCUMENTS_DIR="$HOME/Dokumente"\n');
    write(`${home}/.config/mitoshi-cleaner/config.json`,
        JSON.stringify({projectFolders: [repo.projects], ignore: [`${repo.projects}/app-worktrees/kept`]}));
}

function environment(home) {
    return {
        HOME: home,
        LANG: 'C.UTF-8',
        MITOSHI_SYSTEM_ROOT: `${home}/system`,
        PATH: `${home}/bin:${process.env.PATH}`,
        XDG_CACHE_HOME: '',
        XDG_CONFIG_HOME: '',
        XDG_DATA_HOME: '',
    };
}

// Items come in the order the disk lists folders in, which no engine promises.
const inOrder = report => ({...report, findings: report.findings.toSorted((a, b) => a.id.localeCompare(b.id))});

async function ask(engine, home, ...args) {
    const {status, stdout, stderr} = await start([...ENGINES[engine], ...args], {cwd: '/', env: environment(home)});
    assert.deepEqual([status, stderr], [0, ''], `${engine} ${args.join(' ')}`);
    return stdout.trim().split('\n').map(line => JSON.parse(line));
}

test('both engines report the same items, reasons, sizes and ids', () => withRepository(async repo => {
    fillHome(repo);
    const home = repo.root;
    const busy = `${repo.projects}/app-worktrees/busy`;

    await withProcess(['sleep', '60'], {cwd: busy, stdin: `${home}/.android/avd/Pixel.avd/userdata.img`}, async () => {
        // One after the other: to each engine, the other's programs are using the folders.
        const [expected] = await ask('gjs', home, 'scan');
        const [actual] = await ask('node', home, 'scan');

        assert.deepEqual(inOrder(actual), inOrder(expected));
        // The comparison says nothing unless each check has something to find.
        assert.deepEqual([...new Set(actual.findings.map(({id}) => id.split(':')[0]))].sort(),
            ['cache', 'emulator', 'image', 'leftover', 'system', 'trash', 'volume', 'worktree']);
        const blockers = actual.findings.flatMap(finding => finding.blockers ?? []);
        for (const reason of ['in use', 'has uncommitted changes', 'not merged', 'contains another Git checkout'])
            assert.equal(blockers.includes(reason), true, `${reason}: ${blockers}`);

        const byCheck = lines => Object.fromEntries(lines.map(line => [line.check, inOrder(line)]));
        const expectedLines = await ask('gjs', home, 'scan', '--each');
        const actualLines = await ask('node', home, 'scan', '--each');
        assert.deepEqual(byCheck(actualLines), byCheck(expectedLines));
        assert.deepEqual(actualLines.flatMap(({findings}) => findings.map(({id}) => id)).sort(),
            actual.findings.map(({id}) => id).sort());
    });

    assert.deepEqual(await ask('node', home, 'suggest'), await ask('gjs', home, 'suggest'));
}));

test('one engine removes what the other found', () => withRepository(async repo => {
    fillHome(repo);
    const home = repo.root;
    const [{findings}] = await ask('gjs', home, 'scan');
    const idOf = label => findings.find(finding => finding.label === label).id;

    const [result] = await ask('node', home, 'clean', idOf('npm cache'));

    assert.equal(result.removed.length, 1);
    assert.deepEqual(['.npm/_cacache', '.gradle/caches/8/jar'].map(path => exists(`${home}/${path}`)), [false, true]);
}));

test('names that are not text are handled as they are', () => withFolder(async root => {
    const strange = Buffer.concat([Buffer.from(`${root}/build/`), Buffer.from([0xff, 0xfe])]);
    mkdirSync(`${root}/build`);
    mkdirSync(strange);
    write(`${root}/build/file`, BIG);
    output(['sh', '-c', 'cp "$1/build/file" "$1"/build/*/', 'sh', root]);

    assert.equal(size.sizeBytes(`${root}/build`),
        Number(output(['du', '--summarize', '--block-size=1', `${root}/build`]).split('\t')[0]));
    assert.throws(() => folders.namesIn(`${root}/build`), /cannot be read/);
    assert.throws(() => repositories.findRepositories(`${root}/build`), /cannot be read/);
    folders.removeFolder(`${root}/build`);
    assert.equal(exists(`${root}/build`), false);
}));
