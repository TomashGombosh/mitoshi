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
    js.configs.recommended,
    {
        languageOptions: {sourceType: 'module', globals: gjsGlobals},
    },
    {
        files: ['eslint.config.js', 'desktop/**', 'tests/desktop/**', 'tests/platform/node.js'],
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
        files: ['desktop/**'],
        rules: restrict([{
            regex: `${gnomeOnly}|/extension/(?!engine/(?:domain|app|cleaners)/|engine/cli\\.js$)`,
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
];
