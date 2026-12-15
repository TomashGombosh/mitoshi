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
        files: ['eslint.config.js'],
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
