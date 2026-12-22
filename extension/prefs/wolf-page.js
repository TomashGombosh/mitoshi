import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {WOLF_POSITIONS} from '../engine/domain/settings.js';
import {keepSaved} from './saved-row.js';

const NAMES = {
    'bottom-right': 'Bottom right',
    'bottom-left': 'Bottom left',
    'top-right': 'Top right',
    'top-left': 'Top left',
};

/**
 * The page where the user chooses the wolf's corner. The change is saved at once.
 *
 * @param {object} dependencies
 * @param {{load: () => string, save: (position: string) => void}} dependencies.store
 * @param {(message: string) => void} dependencies.notify
 */
export function wolfPage({store, notify}) {
    const page = new Adw.PreferencesPage({title: 'Wolf', icon_name: 'video-display-symbolic'});
    const group = new Adw.PreferencesGroup({
        title: 'Place on the desktop',
        description: 'Mitoshi sits on the main display and lets clicks through to what is behind him.',
    });
    // Set after markup is off: given together, the text can be read before.
    const row = new Adw.ComboRow({
        use_markup: false,
        model: Gtk.StringList.new(WOLF_POSITIONS.map(position => NAMES[position])),
    });
    row.title = 'Corner';
    group.add(row);
    page.add(group);

    keepSaved(row, 'selected', {
        load: () => WOLF_POSITIONS.indexOf(store.load()),
        save: index => store.save(WOLF_POSITIONS[index]),
    }, notify);
    return page;
}
