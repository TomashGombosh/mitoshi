import Adw from 'gi://Adw';

import {SCHEDULE} from '../monitor/schedule.js';
import {keepSaved} from './saved-row.js';

/**
 * The page that says when Mitoshi checks, whether it asks GitHub, and whether
 * it ticks items for the user. Each change is saved at once.
 *
 * @param {object} dependencies
 * @param {Record<'backgroundScans' | 'askGitHub' | 'preselect',
 *     {load: () => boolean, save: (on: boolean) => void}>} dependencies.stores
 * @param {(message: string) => void} dependencies.notify
 */
export function checkingPage({stores, notify}) {
    const page = new Adw.PreferencesPage({title: 'Checking', icon_name: 'document-open-recent-symbolic'});
    const add = (store, group, title, subtitle) => {
        // Set after markup is off: given together, the text can be read before.
        const row = new Adw.SwitchRow({use_markup: false});
        row.title = title;
        row.subtitle = subtitle;
        const section = new Adw.PreferencesGroup(group);
        section.add(row);
        page.add(section);
        keepSaved(row, 'active', store, notify);
    };

    add(stores.backgroundScans, {
        title: 'Background checks',
        description: 'Mitoshi also checks each time you open its menu. It never removes anything until you confirm.',
    }, 'Check in the background',
    `Every ${SCHEDULE.everySeconds / 3600} hours while plugged in, at the lowest priority`);
    add(stores.askGitHub, {
        title: 'Git worktrees',
        description: 'Every check asks, also in the background, if gh is installed and signed in.',
    }, 'Ask GitHub about merged pull requests',
    'Uses the gh command to recognise squash merges. When off, only merge commits count.');
    add(stores.preselect, {title: 'Review'}, 'Tick items that can be made again',
        'Permanent items and items that ask for your password always start unticked.');
    return page;
}
