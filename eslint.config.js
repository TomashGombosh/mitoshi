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
        files: ['extension/engine/domain/**', 'extension/engine/app/**', 'extension/monitor/mood.js', 'extension/monitor/schedule.js',
            'extension/panel/advice.js'],
        rules: restrict([{
            group: ['gi://*', 'resource://*', 'system'],
            message: 'Rules and use cases stay independent of the platform.',
        }]),
    },
];
