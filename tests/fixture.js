// Throwaway repositories in a temporary folder, isolated from the user's Git settings.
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
