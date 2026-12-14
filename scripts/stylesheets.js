// Writes the panel's stylesheets, one for each shell theme, from the design tokens.
import Gio from 'gi://Gio';
import System from 'system';

const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const read = path => new TextDecoder().decode(root.resolve_relative_path(path).load_contents(null)[1]);
const THEMES = ['light', 'dark'];

/** The file name and text of each theme's stylesheet. */
export function stylesheets() {
    const tokens = JSON.parse(read('assets/design-tokens.json'));
    const template = read('assets/panel.template.css');
    return THEMES.map(theme => {
        const roles = tokens.semantic[theme];
        const text = template.replace(/@([a-z-]+)/g, (_match, role) => {
            const colour = tokens.primitive[roles[role]];
            if (!/^#[0-9a-f]{6}$/i.test(colour ?? ''))
                throw new Error(`${theme} has no colour for @${role}`);
            return colour;
        });
        return {path: `extension/stylesheet-${theme}.css`, text: `/* Written by npm run styles. Do not edit. */\n${text}`};
    });
}

if (System.programPath === Gio.File.new_for_uri(import.meta.url).get_path()) {
    for (const {path, text} of stylesheets()) {
        root.resolve_relative_path(path).replace_contents(new TextEncoder().encode(text), null, false,
            Gio.FileCreateFlags.NONE, null);
        print(`Wrote ${path}`);
    }
}
