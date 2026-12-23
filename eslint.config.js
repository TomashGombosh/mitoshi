import js from '@eslint/js';
import globals from 'globals';

const gjsGlobals = {
    ARGV: 'readonly',
    console: 'readonly',
    log: 'readonly',
    logError: 'readonly',
    print: 'readonly',
    printerr: 'readonly',
    TextDecoder: 'readonly',
    TextEncoder: 'readonly',
};

const restrict = (patterns) => ({'no-restricted-imports': ['error', {patterns}]});

const peer = /\.\/[\w-]+\.js/;
const domain = /\.\.\/domain\/[\w-]+\.js/;
const engineDomain = /\.\.\/engine\/domain\/[\w-]+\.js/;

const gnomeOnly = '^(?:gi:|resource:|system$|gettext$|cairo$)';

// The modules that decide, which the desktop app takes from the extension as they are.
const shared = 'engine/domain/|panel/(?:advice|scanner|explanations)\\.js$|monitor/(?:meters|mood|schedule)\\.js$|' +
    'wolf/motion\\.js$';
// The app starts the engine as a program, and shares only what reads the settings file with it.
const appOutside = `${gnomeOnly}|/extension/(?!${shared})|(?<!/extension)/engine/(?!adapters/)`;

const off = names => Object.fromEntries(Object.keys(names).map(name => [name, 'off']));

function allowOnly(...imports) {
    const allowed = imports.map(pattern => pattern.source).join('|');
    return {
        ...restrict([{
            regex: `^(?!(?:${allowed})$)`,
            caseSensitive: true,
            message: 'Keep dependencies inward. Inject platform operations from the entry point.',
        }]),
        // no-restricted-imports only checks static imports and re-exports.
        'no-restricted-syntax': ['error', {
            selector: 'ImportExpression',
            message: 'Use static imports so ESLint can check the dependency direction.',
        }],
    };
}

export default [
    {ignores: ['dist/**']},
    js.configs.recommended,
    {
        languageOptions: {sourceType: 'module', globals: gjsGlobals},
    },
    {
        files: ['eslint.config.js', 'desktop/**', 'tests/desktop/**', 'tests/app/**', 'tests/platform/node.js'],
        languageOptions: {globals: globals.node},
    },
    {
        files: ['extension/extension.js', 'extension/ui/**', 'extension/wolf/**', 'extension/monitor/**', 'extension/panel/**'],
        rules: restrict([{
            group: ['gi://Gtk*', 'gi://Gdk*', 'gi://Adw*'],
            message: 'The shell process must not load GTK libraries.',
        }]),
    },
    {
        files: ['extension/prefs.js', 'extension/prefs/**'],
        rules: restrict([{
            group: ['gi://St*', 'gi://Shell*', 'gi://Clutter*', 'gi://Meta*', 'resource:///org/gnome/shell/ui/**'],
            message: 'The preferences window runs outside the shell.',
        }]),
    },
    {
        files: ['extension/engine/domain/**'],
        rules: allowOnly(peer),
    },
    {
        files: ['extension/engine/app/**', 'extension/engine/cleaners/**'],
        rules: allowOnly(peer, domain),
    },
    {
        files: ['extension/engine/cli.js'],
        rules: allowOnly(/\.\/domain\/[\w-]+\.js/),
    },
    {
        // GJS and Node.js both run these.
        files: ['extension/engine/{domain,app,cleaners}/**', 'extension/engine/cli.js', 'tests/engine/**'],
        languageOptions: {
            globals: {ARGV: 'off', log: 'off', logError: 'off', print: 'off', printerr: 'off'},
        },
    },
    {
        files: ['tests/engine/**'],
        rules: restrict([{
            regex: `${gnomeOnly}|^node:|/engine/(?!(?:domain|app|cleaners)/)`,
            message: 'Both engines run these scenarios. Take the engine from engine-under-test.js and the rest from fixture.js.',
        }]),
    },
    {
        files: ['desktop/engine/**'],
        rules: restrict([{
            // The app runs the engine, never the other way round.
            regex: `${gnomeOnly}|/extension/(?!engine/(?:domain|app|cleaners)/|engine/cli\\.js$)|(?<!/engine)/app/`,
            message: 'Node.js can only run the rules, use cases and cleaners of the extension.',
        }]),
    },
    {
        files: ['desktop/engine/adapters/**'],
        rules: restrict([{
            regex: `${gnomeOnly}|/extension/(?!engine/domain/)|/systems?(?:/|\\.js$)`,
            message: 'These run on every system. What differs belongs in systems/.',
        }]),
    },
    {
        files: ['desktop/app/**'],
        rules: restrict([{
            regex: appOutside,
            message: 'The app shares the modules that decide, and runs the engine as a program of its own.',
        }]),
    },
    {
        // Node.js runs these without Electron, in the tests too.
        files: ['desktop/app/core/**'],
        rules: restrict([{
            regex: `${appOutside}|^electron$|^@|/(?:shell|pages)/`,
            message: 'Keep Electron and what the system offers in shell/, and hand it in.',
        }]),
    },
    {
        files: ['desktop/app/pages/**'],
        languageOptions: {globals: {...off(globals.node), ...off(gjsGlobals), ...globals.browser}},
        rules: allowOnly(peer, /\.\.\/\.\.\/\.\.\/extension\/wolf\/motion\.js/),
    },
    {
        files: ['desktop/app/preload.cjs'],
        languageOptions: {sourceType: 'commonjs'},
    },
    {
        files: ['extension/monitor/{meters,mood,schedule}.js'],
        rules: allowOnly(/\.\/(meters|mood|schedule)\.js/, engineDomain),
    },
    {
        files: ['extension/panel/advice.js'],
        rules: allowOnly(engineDomain),
    },
    {
        files: ['extension/panel/scanner.js'],
        rules: allowOnly(/\.\/advice\.js/, engineDomain),
    },
    {
        files: ['extension/panel/explanations.js'],
        rules: allowOnly(/\.\/advice\.js/),
    },
    {
        files: ['extension/wolf/motion.js'],
        rules: allowOnly(),
    },
];
