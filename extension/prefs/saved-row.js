/**
 * Shows a saved setting in a row and saves each change at once. A file that
 * cannot be read is shown and never overwritten. A change that cannot be saved
 * is undone.
 *
 * @param {object} row an Adw.ActionRow
 * @param {string} property the row's property that shows the setting
 * @param {{load: () => any, save: (value: any) => void}} store
 * @param {(message: string) => void} notify
 * @returns {((value: any) => void)|null} shows a value that was saved elsewhere; null if
 *     the file cannot be read
 */
export function keepSaved(row, property, store, notify) {
    let saved;
    try {
        saved = store.load();
    } catch (error) {
        // Saving into a file that cannot be read would overwrite it.
        row.sensitive = false;
        row.subtitle = `The settings file cannot be read: ${error.message}`;
        return null;
    }
    row[property] = saved;

    row.connect(`notify::${property}`, () => {
        // Also the notice for putting it back, which GObject sends only after this returns.
        if (row[property] === saved)
            return;
        try {
            store.save(row[property]);
            saved = row[property];
        } catch (error) {
            notify(error.message);
            row[property] = saved;
        }
    });
    return value => {
        saved = value;
        row[property] = value;
    };
}
