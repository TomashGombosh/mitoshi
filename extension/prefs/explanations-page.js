import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {checkKeyProvider, ExplanationError, OPENROUTER_DEFAULT_MODEL, providers, validModel}
    from '../panel/explanations.js';

export function explanationsPage({load, save, lookupKey, storeKey, clearKey, notify}) {
    const page = new Adw.PreferencesPage({title: 'Explain', icon_name: 'dialog-information-symbolic'});
    const group = new Adw.PreferencesGroup({
        title: 'AI explanations',
        description: 'Off by default. Review each request before sending. Names may be private and your provider may charge you.',
    });
    page.add(group);
    const names = Object.keys(providers);
    const provider = new Adw.ComboRow({title: 'Provider', model: Gtk.StringList.new(names)});
    const model = new Adw.EntryRow({title: 'Model ID from your provider'});
    const key = new Adw.PasswordEntryRow({title: 'API key (blank uses saved key)'});
    const status = new Adw.ActionRow({title: 'Off', use_markup: false});
    const enable = new Gtk.Button({label: 'Save and enable', valign: Gtk.Align.CENTER});
    const disable = new Gtk.Button({label: 'Turn off', valign: Gtk.Align.CENTER});
    const forget = new Gtk.Button({label: 'Forget selected provider’s key'});
    status.add_suffix(enable);
    status.add_suffix(disable);
    for (const row of [provider, model, key, status, forget])
        group.add(row);

    let saved;
    try {
        saved = load();
    } catch {
        group.sensitive = false;
        status.title = 'Cannot read settings';
        return page;
    }
    function refresh() {
        disable.sensitive = Boolean(saved);
        status.title = saved ? `On · ${saved.provider}` : 'Off';
    }
    function select() {
        const name = names[provider.selected];
        const defaultModel = name === 'OpenRouter' ? OPENROUTER_DEFAULT_MODEL : '';
        key.text = '';
        model.title = defaultModel ? `Chat model ID (try ${defaultModel})` : 'Model ID from your provider';
        model.text = saved?.provider === name ? saved.model : defaultModel;
    }
    provider.selected = Math.max(0, names.indexOf(saved?.provider));
    select();
    refresh();
    provider.connect('notify::selected', select);

    function action(button, change) {
        button.connect('clicked', async () => {
            group.sensitive = false;
            try {
                await change(names[provider.selected]);
            } catch (error) {
                notify(error instanceof ExplanationError ? error.message :
                    'Could not update Explain. Check GNOME Keyring and your settings file.');
            } finally {
                group.sensitive = true;
                refresh();
            }
        });
    }

    action(enable, async name => {
        const id = model.text.trim();
        const secret = key.text.trim();
        const selectedKey = validModel(id) && (secret || await lookupKey(name, null));
        if (!selectedKey) {
            notify('Enter a model ID and API key for this provider.');
            return;
        }
        checkKeyProvider(name, selectedKey);
        if (secret) {
            if (!await storeKey(name, secret))
                throw new Error('Key was not saved.');
            key.text = '';
        }
        const settings = {provider: name, model: id};
        save(settings);
        saved = settings;
        notify('Explain is enabled. Review each request in the cleanup panel.');
    });
    function turnOff() {
        save(null);
        saved = null;
        key.text = '';
    }
    action(disable, turnOff);
    action(forget, async name => {
        if (saved?.provider === name)
            turnOff();
        await clearKey(name);
        key.text = '';
        notify(`Removed the saved key for ${name}.`);
    });
    return page;
}
