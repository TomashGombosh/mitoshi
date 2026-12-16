import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {providers} from '../../extension/panel/explanations.js';
import {explanationsPage} from '../../extension/prefs/explanations-page.js';
import {assertEqual, test} from '../harness.js';

Adw.init();

function find(widget, matches) {
    if (matches(widget))
        return widget;
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = find(child, matches);
        if (found)
            return found;
    }
    return null;
}

test('Explain saves a key separately, clears the entry and can be turned off', async () => {
    const events = [];
    const page = explanationsPage({
        load: () => null,
        save: settings => events.push(settings),
        lookupKey: () => null,
        storeKey: (name, key) => events.push([name, key]),
        clearKey: name => events.push(name),
        notify: () => {},
    });
    const click = async label => {
        find(page, widget => widget instanceof Gtk.Button && widget.label === label).emit('clicked');
        await null;
        await null;
    };
    const key = find(page, widget => widget instanceof Adw.PasswordEntryRow);
    const model = find(page, widget => widget instanceof Adw.EntryRow && widget !== key);
    assertEqual(events, []);
    key.text = 'test-key';
    model.text = 'test-model';
    await click('Save and enable');
    assertEqual(key.text, '');
    assertEqual(events, [['Anthropic', 'test-key'], {provider: 'Anthropic', model: 'test-model'}]);
    await click('Turn off');
    assertEqual(events.at(-1), null);
    await click('Forget selected provider’s key');
    assertEqual(events.at(-1), 'Anthropic');
});

test('OpenRouter suggests a chat model and a mistargeted OpenRouter key stays out of the keyring', async () => {
    const events = [];
    const messages = [];
    const saved = {provider: 'OpenAI', model: 'gpt-test'};
    const page = explanationsPage({
        load: () => saved,
        save: settings => events.push(settings),
        lookupKey: () => null,
        storeKey: (name, key) => events.push([name, key]),
        clearKey: () => {},
        notify: message => messages.push(message),
    });
    const provider = find(page, widget => widget instanceof Adw.ComboRow);
    const key = find(page, widget => widget instanceof Adw.PasswordEntryRow);
    const model = find(page, widget => widget instanceof Adw.EntryRow && widget !== key);
    const enable = find(page, widget => widget instanceof Gtk.Button && widget.label === 'Save and enable');
    key.text = 'sk-or-v1-test-key';
    enable.emit('clicked');
    await null;
    await null;
    assertEqual(events, []);
    assertEqual(messages.at(-1).includes('Select OpenRouter'), true);

    provider.selected = Object.keys(providers).indexOf('OpenRouter');
    assertEqual(model.text, 'openrouter/free');
    assertEqual(key.text, '');
    key.text = 'sk-or-v1-test-key';
    enable.emit('clicked');
    await null;
    await null;
    assertEqual(events, [['OpenRouter', 'sk-or-v1-test-key'], {provider: 'OpenRouter', model: 'openrouter/free'}]);
});
