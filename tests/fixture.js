// Throwaway folders and repositories, isolated from the user's Git settings.
import {
    exists, link, makeFolder, onNode, read, removeAll, setVariable, sleep, startProgram, temporaryFolder, variable, write,
} from './platform.js';

const {output} = await import(`../${onNode ? 'desktop' : 'extension'}/engine/adapters/run.js`);

export {exists, link, makeFolder, read, sleep, write};

for (const [name, value] of Object.entries({
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
}))
    setVariable(name, value);

/** The time in epoch seconds. */
export const now = () => Math.floor(Date.now() / 1000);

/** Waits for `condition` to give something true, and returns it. */
export async function until(what, condition, seconds = 20) {
    for (let waited = 0; waited < seconds * 10; waited++) {
        const value = condition();
        if (value)
            return value;
        await sleep(100);
    }
    throw new Error(`Waited ${seconds} seconds for ${what}`);
}

/** Whether the kernel watches a folder for this process, as a file monitor asks it to. */
export function watches(folder) {
    const inode = Number(output(['stat', '--format=%i', '--', folder])).toString(16);
    return output(['sh', '-c', 'cat /proc/$PPID/fdinfo/* 2>/dev/null; true'])
        .split('\n').some(line => line.startsWith('inotify ') && line.split(' ').includes(`ino:${inode}`));
}

/** Puts a stand-in program, a shell script, where `path` says. */
export function writeProgram(path, text) {
    write(path, text);
    output(['chmod', '755', path]);
}

/** Runs `use` with a variable of this process set to something else. */
export async function withVariable(name, value, use) {
    const before = variable(name);
    setVariable(name, value);
    try {
        await use();
    } finally {
        setVariable(name, before);
    }
}

/** A stand-in for GitHub that knows no pull requests. */
export const noPullRequests = repositories => repositories.map(() => null);

/** Runs `use` with an empty temporary folder, then removes it. */
export async function withFolder(use) {
    const root = temporaryFolder();
    try {
        await use(root);
    } finally {
        removeAll(root);
    }
}

/** Runs `use` while another program is running, then stops it. */
export async function withProcess(argv, options, use) {
    const program = startProgram(argv, options);
    try {
        await use(program.pid);
    } finally {
        await program.stop();
    }
}

// Answers as Podman would, from the files beside it, and records each request.
const PODMAN = `#!/bin/sh
here=$(dirname "$0")
echo "$*" >> "$here/calls"
answer() { cat "$here/$1" 2>/dev/null || echo '[]'; }
refuse() { if [ -f "$here/refusal" ]; then cat "$here/refusal" >&2; exit 2; fi; }
case "$*" in
    'images --format json') answer images.json ;;
    'system df --format json') answer df.json ;;
    'volume ls --filter dangling=true --format json') answer volumes.json ;;
    'unshare '*) shift; exec "$@" ;;
    'rmi -- '*) if [ -f "$here/df-after.json" ]; then cp "$here/df-after.json" "$here/df.json"; fi; refuse ;;
    'volume rm -- '*) refuse ;;
    *) echo "unexpected: $*" >&2; exit 125 ;;
esac
`;

/** Puts a stand-in `podman` in `folder`. */
export function fakePodman(folder) {
    const program = `${folder}/podman`;
    writeProgram(program, PODMAN);
    return {
        program,
        set: (name, value) => write(`${folder}/${name}`, typeof value === 'string' ? value : JSON.stringify(value)),
        calls: () => read(`${folder}/calls`).trim().split('\n'),
    };
}

/**
 * Creates `projects/app` with an `origin` whose default branch is main, runs
 * `use`, then removes everything.
 */
export async function withRepository(use) {
    const root = temporaryFolder();
    const projects = `${root}/projects`;
    const app = `${projects}/app`;
    const git = (directory, ...args) => output(['git', '-C', directory, ...args]).trim();

    const commit = (directory, file) => {
        write(`${directory}/${file}`, file);
        git(directory, 'add', '-A');
        git(directory, 'commit', '-q', '-m', file);
        return git(directory, 'rev-parse', 'HEAD');
    };
    const addWorktree = (name, parent = `${projects}/app-worktrees`) => {
        const path = `${parent}/${name}`;
        git(app, 'worktree', 'add', '-q', '-b', name, path);
        return path;
    };
    const merge = branch => {
        git(app, 'merge', '-q', '--no-ff', '-m', `merge ${branch}`, branch);
        git(app, 'push', '-q', 'origin', 'main');
    };
    // A worktree whose branch has work that came into main through a merge commit.
    const addMergedWorktree = (name, parent) => {
        const path = addWorktree(name, parent);
        commit(path, `${name}.txt`);
        merge(name);
        return path;
    };

    try {
        output(['git', 'init', '-q', '--bare', '-b', 'main', `${root}/origin.git`]);
        output(['git', 'init', '-q', '-b', 'main', app]);
        commit(app, 'first.txt');
        git(app, 'remote', 'add', 'origin', `${root}/origin.git`);
        git(app, 'push', '-q', 'origin', 'main');
        git(app, 'remote', 'set-head', 'origin', 'main');

        await use({root, projects, app, git, commit, merge, addWorktree, addMergedWorktree});
    } finally {
        removeAll(root);
    }
}
