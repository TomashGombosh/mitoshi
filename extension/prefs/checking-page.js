import Adw from 'gi://Adw';

import {SCHEDULE} from '../monitor/schedule.js';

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

    let saved;
    try {
        saved = store.load();
    } catch (error) {
        // Saving into a file that cannot be read would overwrite it.
        row.sensitive = false;
        row.subtitle = `The settings file cannot be read: ${error.message}`;
        return page;
    }
    row.active = saved;

    row.connect('notify::active', () => {
        // Also the notice for putting it back, which GObject sends only after this returns.
        if (row.active === saved)
            return;
        try {
            store.save(row.active);
            saved = row.active;
        } catch (error) {
            notify(error.message);
            row.active = saved;
        }
    });
    return page;
}
