import Adw from 'gi://Adw';
import GLib from 'gi://GLib';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {loadBackgroundScans, loadConfig, saveBackgroundScans, saveConfig} from './engine/adapters/config.js';
import {realPath} from './engine/adapters/folders.js';
import {checkingPage} from './prefs/checking-page.js';
import {foldersPage} from './prefs/folders-page.js';
import {chooseFolder, suggestions} from './prefs/system.js';

export default class MitoshiCleanerPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const notify = message => {
            const toast = new Adw.Toast({use_markup: false});
            toast.title = message;
            window.add_toast(toast);
        };
        window.add(foldersPage({
            home: realPath(GLib.get_home_dir()),
            store: {load: () => loadConfig(), save: folders => saveConfig(folders)},
            suggest: () => suggestions(`${this.path}/engine/main.js`),
            chooseFolder: () => chooseFolder(window),
            notify,
        }));
        window.add(checkingPage({
            store: {load: () => loadBackgroundScans(), save: on => saveBackgroundScans(on)},
            notify,
        }));
    }
}
