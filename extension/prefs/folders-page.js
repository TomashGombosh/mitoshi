import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {isWithin} from '../engine/domain/paths.js';
import {addFolder, folderProblem, removeFolder, shortenHome} from '../engine/domain/settings.js';

// Rows are replaced as a whole whenever the folders change.
function section(title, description) {
    const group = new Adw.PreferencesGroup({title, description});
    let rows = [];
    return {
        group,
        show(next) {
            rows.forEach(row => group.remove(row));
            next.forEach(row => group.add(row));
            rows = next;
        },
    };
}

function button(properties, clicked) {
    const widget = new Gtk.Button({valign: Gtk.Align.CENTER, ...properties});
    widget.connect('clicked', clicked);
    return widget;
}

// Folder names are text: an `&` in one is not markup.
function row(title, subtitle, suffix) {
    // Set after markup is off: given together, the text can be read before.
    const widget = new Adw.ActionRow({use_markup: false});
    widget.title = title;
    widget.subtitle = subtitle ?? '';
    if (suffix)
        widget.add_suffix(suffix);
    return widget;
}

/**
 * The page where the user chooses the folders Mitoshi works in. Each change is
 * saved at once.
 *
 * @param {object} dependencies
 * @param {string} dependencies.home
 * @param {{load: () => {projectFolders: string[], ignore: string[]},
 *     save: (folders: {projectFolders: string[], ignore: string[]}) => void}} dependencies.store
 * @param {() => Promise<Array<{path: string, checkouts: number}>>} dependencies.suggest
 * @param {() => Promise<string|null>} dependencies.chooseFolder null if the user gave up
 * @param {(message: string) => void} dependencies.notify
 */
export function foldersPage({home, store, suggest, chooseFolder, notify}) {
    const page = new Adw.PreferencesPage({title: 'Folders', icon_name: 'folder-symbolic'});
    const projects = section('Project folders', 'Mitoshi looks for worktrees and build folders only inside these.');
    const suggested = section('Suggested', 'Folders that hold Git checkouts.');
    const ignored = section('Ignored folders', 'Mitoshi leaves these alone.');
    [projects, suggested, ignored].forEach(one => page.add(one.group));
    let suggestions = [];

    const change = (list, update, path) => {
        try {
            const folders = store.load();
            store.save({...folders, [list]: update(folders[list], path)});
        } catch (error) {
            notify(error.message);
        }
        render();
    };

    const choose = async list => {
        try {
            const path = await chooseFolder();
            if (path === null)
                return;
            const problem = list === 'projectFolders' ? folderProblem(path, home) : null;
            if (problem)
                notify(problem);
            else
                change(list, addFolder, path);
        } catch (error) {
            notify(error.message);
        }
    };
    const addButtons = [[projects, 'projectFolders'], [ignored, 'ignore']].map(([one, list]) => {
        const add = button({label: 'Add folder…'}, () => choose(list));
        one.group.set_header_suffix(add);
        return add;
    });

    const chosen = (list, path) => row(shortenHome(path, home), null, button({
        icon_name: 'user-trash-symbolic',
        tooltip_text: `Remove ${shortenHome(path, home)}`,
        css_classes: ['flat'],
    }, () => change(list, removeFolder, path)));

    function render() {
        let folders;
        try {
            folders = store.load();
        } catch (error) {
            // Editing a file that cannot be read would overwrite it.
            projects.show([row('The settings file cannot be read', error.message)]);
            suggested.group.visible = false;
            ignored.group.visible = false;
            addButtons.forEach(add => (add.visible = false));
            return;
        }
        const {projectFolders, ignore} = folders;

        projects.show(projectFolders.length === 0
            ? [row('No folders chosen yet', 'Add one, or pick a suggestion.')]
            : projectFolders.map(path => chosen('projectFolders', path)));
        ignored.show(ignore.map(path => chosen('ignore', path)));

        const open = suggestions.filter(({path}) => !isWithin(path, [...projectFolders, ...ignore]));
        suggested.group.visible = open.length > 0;
        suggested.show(open.map(({path, checkouts}) => row(
            shortenHome(path, home),
            `${checkouts} Git ${checkouts === 1 ? 'checkout' : 'checkouts'}`,
            button({label: 'Add', tooltip_text: `Add ${shortenHome(path, home)}`},
                () => change('projectFolders', addFolder, path)))));
    }

    render();
    suggest().then(found => {
        suggestions = found;
        render();
    }).catch(error => notify(`Could not look for folders: ${error.message}`));

    return page;
}
