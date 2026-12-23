import Adw from 'gi://Adw';

import {SCHEDULE} from '../monitor/schedule.js';
import {keepSaved} from './saved-row.js';

/**
 * The page that turns background checks on or off. The change is saved at once.
 *
 * @param {object} dependencies
 * @param {{load: () => boolean, save: (on: boolean) => void}} dependencies.store
 * @param {(message: string) => void} dependencies.notify
 */
export function checkingPage({store, notify}) {
    const page = new Adw.PreferencesPage({title: 'Checking', icon_name: 'document-open-recent-symbolic'});
    const group = new Adw.PreferencesGroup({
        title: 'Background checks',
        description: 'Mitoshi also checks each time you open its menu. It never removes anything until you confirm.',
    });
    // Set after markup is off: given together, the text can be read before.
    const row = new Adw.SwitchRow({use_markup: false});
    row.title = 'Check in the background';
    row.subtitle = `Every ${SCHEDULE.everySeconds / 3600} hours while plugged in, at the lowest priority`;
    group.add(row);
    page.add(group);

    keepSaved(row, 'active', store, notify);
    return page;
}
