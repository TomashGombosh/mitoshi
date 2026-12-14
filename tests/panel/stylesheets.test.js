import Gio from 'gi://Gio';

import {stylesheets} from '../../scripts/stylesheets.js';
import {assertEqual, test} from '../harness.js';

const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_parent();

test('the stylesheets match the design tokens: run npm run styles after changing either', () => {
    for (const {path, text} of stylesheets()) {
        const [, contents] = root.resolve_relative_path(path).load_contents(null);
        assertEqual(new TextDecoder().decode(contents) === text, true);
    }
});

test('the light and dark stylesheets differ only in colour', () => {
    const [light, dark] = stylesheets().map(({text}) => text.replace(/#[0-9a-f]{6}/gi, '#'));
    assertEqual(light === dark, true);
});
