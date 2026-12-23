import Adw from 'gi://Adw';
import GLib from 'gi://GLib';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
    loadAskGitHub, loadBackgroundScans, loadConfig, loadExplanations, loadPreselect, loadWolfPosition,
    saveAskGitHub, saveBackgroundScans, saveConfig, saveExplanations, savePreselect, saveWolfPosition,
} from './engine/adapters/config.js';
import {realPath} from './engine/adapters/folders.js';
import {clearKey, lookupKey, storeKey} from './engine/adapters/keyring.js';
import {wolfPosition} from './engine/adapters/settings-file.js';
import {SettingWatch} from './monitor/settings.js';
import {checkingPage} from './prefs/checking-page.js';
import {explanationsPage} from './prefs/explanations-page.js';
import {foldersPage} from './prefs/folders-page.js';
import {chooseFolder, suggestions} from './prefs/system.js';
import {wolfPage} from './prefs/wolf-page.js';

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
            stores: {
                backgroundScans: {load: () => loadBackgroundScans(), save: on => saveBackgroundScans(on)},
                askGitHub: {load: () => loadAskGitHub(), save: on => saveAskGitHub(on)},
                preselect: {load: () => loadPreselect(), save: on => savePreselect(on)},
            },
            notify,
        }));
        window.add(wolfPage({
            store: {
                load: () => loadWolfPosition(),
                save: position => saveWolfPosition(position),
                follow: changed => {
                    const watch = new SettingWatch({pick: wolfPosition, changed});
                    window.connect('close-request', () => {
                        watch.destroy();
                        return false;
                    });
                },
            },
            notify,
        }));
        window.add(explanationsPage({
            load: loadExplanations, save: saveExplanations, lookupKey, storeKey, clearKey, notify,
        }));
    }
}
