import Gio from 'gi://Gio';
import Pango from 'gi://Pango';

import {ExplanationError} from '../panel/explanations.js';
import {previewItem, sendExplanation} from '../panel/provider.js';
import {button, column, row, text} from './widgets.js';

/** This view can display a reply but has no access to selection or cleanup. */
export function explainButton(item, finding, check, preferences) {
    const box = column({style_class: 'mitoshi-note', visible: false});
    item.add_child(box);
    let pending = null;

    function close() {
        pending?.cancel();
        pending = null;
        box.visible = false;
        box.destroy_all_children();
    }
    box.connect('destroy', () => pending?.cancel());

    function addText(value, style) {
        const label = text(value, style);
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        box.add_child(label);
    }

    function message(value) {
        box.destroy_all_children();
        addText(value, 'mitoshi-copy');
    }

    async function send(request) {
        const operation = new Gio.Cancellable();
        pending = operation;
        message('Asking for an explanation…');
        box.add_child(button('Cancel', close));
        try {
            const answer = await sendExplanation(request, operation);
            if (!operation.is_cancelled())
                message(`AI explanation · ${request.provider}\n${answer}`);
        } catch (error) {
            if (!operation.is_cancelled()) {
                message(error instanceof ExplanationError ? error.message :
                    'No explanation available. Check your connection, provider, model and saved key.');
                box.add_child(button('Preferences', preferences));
            }
        } finally {
            if (pending === operation)
                pending = null;
        }
    }

    return button('Explain', async () => {
        if (box.visible) {
            close();
            return;
        }
        box.visible = true;
        const operation = new Gio.Cancellable();
        pending = operation;
        message('Reading Explain settings…');
        let request;
        try {
            request = await previewItem(finding, check, operation);
        } catch {
            if (!operation.is_cancelled()) {
                message('Check your Explain settings in Preferences.');
                box.add_child(button('Preferences', preferences));
            }
            return;
        } finally {
            if (pending === operation)
                pending = null;
        }
        if (operation.is_cancelled())
            return;
        if (!request) {
            message('AI explanations are off. Set up a provider in Preferences to use them.');
            box.add_child(button('Preferences', preferences));
            return;
        }
        message(`What will be sent to ${request.provider} · Check for private names. Your API key is used for authentication.`);
        addText(request.body, 'mitoshi-files');
        const actions = row({style_class: 'mitoshi-footer'});
        actions.add_child(button('Cancel', close));
        actions.add_child(button('Send', () => send(request), {kind: 'primary'}));
        box.add_child(actions);
    });
}
