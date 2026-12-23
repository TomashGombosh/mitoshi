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
const DROPPED = 'Placed by hand';

/**
 * The page where the user chooses the wolf's corner. The change is saved at once.
 * After a drag it also lists the place he was dropped, to go back to.
 *
 * @param {object} dependencies
 * @param {object} dependencies.store
 * @param {() => string|object} dependencies.store.load
 * @param {(position: string|object) => void} dependencies.store.save
 * @param {(changed: (position: string|object) => void) => void} dependencies.store.follow
 *     says when the position changes: he can be dragged while this page is open
 * @param {(message: string) => void} dependencies.notify
 */
export function wolfPage({store, notify}) {
    const page = new Adw.PreferencesPage({title: 'Wolf', icon_name: 'video-display-symbolic'});
    const group = new Adw.PreferencesGroup({
        title: 'Place on the desktop',
        description: 'Mitoshi sits on the main display and lets clicks through to what is behind him. ' +
            'To put him anywhere else, choose Move Mitoshi in the top-bar menu.',
    });
    // Set after markup is off: given together, the text can be read before.
    const model = Gtk.StringList.new(WOLF_POSITIONS.map(position => NAMES[position]));
    const row = new Adw.ComboRow({use_markup: false, model});
    row.title = 'Corner';
    group.add(row);
    page.add(group);

    let dropped = null;
    const indexOf = position => {
        if (WOLF_POSITIONS.includes(position))
            return WOLF_POSITIONS.indexOf(position);
        if (!dropped)
            model.append(DROPPED);
        dropped = position;
        return WOLF_POSITIONS.length;
    };
    const show = keepSaved(row, 'selected', {
        load: () => indexOf(store.load()),
        save: index => store.save(WOLF_POSITIONS[index] ?? dropped),
    }, notify);
    if (show)
        store.follow(position => show(indexOf(position)));
    return page;
}
