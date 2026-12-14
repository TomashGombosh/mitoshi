// Throwaway folders and repositories, isolated from the user's Git settings.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {output} from '../extension/engine/adapters/run.js';

for (const [name, value] of Object.entries({
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
}))
    GLib.setenv(name, value, true);

export function write(path, text) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, text);
}

/** A stand-in for GitHub that knows no pull requests. */
export const noPullRequests = repositories => repositories.map(() => null);

/** Runs `use` with an empty temporary folder, then removes it. */
export async function withFolder(use) {
    const root = GLib.Dir.make_tmp('mitoshi-test-XXXXXX');
    try {
        await use(root);
    } finally {
        output(['rm', '-rf', '--', root]);
    }
}

/** Runs `use` while another program is running, then stops it. */
export async function withProcess(argv, {cwd, stdin} = {}, use) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    if (cwd)
        launcher.set_cwd(cwd);
    if (stdin)
        launcher.set_stdin_file_path(stdin);
    const process = launcher.spawnv(argv);
    try {
        await use(process.get_identifier());
    } finally {
        process.force_exit();
        process.wait(null);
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
    write(program, PODMAN);
    output(['chmod', '755', program]);
    return {
        program,
        set: (name, value) => write(`${folder}/${name}`, typeof value === 'string' ? value : JSON.stringify(value)),
        calls() {
            const [, contents] = GLib.file_get_contents(`${folder}/calls`);
            return new TextDecoder().decode(contents).trim().split('\n');
        },
    };
}

/**
 * Creates `projects/app` with an `origin` whose default branch is main, runs
 * `use`, then removes everything.
 */
export async function withRepository(use) {
    const root = GLib.Dir.make_tmp('mitoshi-test-XXXXXX');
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
        output(['rm', '-rf', '--', root]);
    }
}
