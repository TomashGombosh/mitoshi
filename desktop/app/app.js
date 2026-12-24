import process from 'node:process';

import {app, Menu} from 'electron';

import {initialMood, nextMood} from '../../extension/monitor/mood.js';
import {Scanner} from '../../extension/panel/scanner.js';
import {BackgroundScans} from './core/background.js';
import './core/log.js';
import {Explanations} from './core/explain.js';
import {Notices} from './core/notices.js';
import {Panel} from './core/panel.js';
import {Preferences} from './core/preferences.js';
import {ScanStore} from './core/scan-store.js';
import {Settings} from './core/settings.js';
import {registerPages} from './shell/pages.js';
import {PanelWindow} from './shell/panel-window.js';
import {PreferencesWindow} from './shell/preferences-window.js';
import {TrayIcon} from './shell/tray.js';
import {WolfWindow} from './shell/wolf-window.js';

const READING_SECONDS = 5;

function build({places, engine, meters, keys, login, power, fetch, notify, openFolder}) {
    const settings = new Settings(places.settings);
    const scanner = new Scanner({engine, store: new ScanStore(places.lastScan)});
    const explanations = new Explanations({
        settings,
        lookupKey: provider => keys.lookup(provider),
        fetch,
        changed: () => panelWindow.refresh(),
    });

    // A pose the panel asks for while cleaning, over the one the readings give.
    let override = null;
    let mood = initialMood;
    const showPose = () => {
        const pose = override ?? mood.pose;
        wolf.pose = pose;
        tray.pose = pose;
    };

    const panel = new Panel({
        engine,
        scanner,
        explanations,
        desktop: {
            close: () => panelWindow.close(),
            openPreferences: () => preferencesWindow.open(),
            openFolder,
        },
        setPose: pose => {
            override = pose;
            showPose();
        },
        changed: () => panelWindow.refresh(),
    });
    const panelWindow = new PanelWindow({
        view: () => panel.view,
        act: (name, value) => panel.act(name, value),
        openMenu: window => tray.menu.popup({window}),
        iconBounds: () => tray.bounds,
        opened() {
            // The file may have been changed by hand, or by Mitoshi in GNOME.
            follow();
            panel.opened();
        },
        closed: () => panel.closed(),
    });

    const preferences = new Preferences({
        settings,
        keys,
        login,
        suggest: () => engine.suggest(),
        chooseFolder: () => preferencesWindow.chooseFolder(),
        changed: () => preferencesWindow.refresh(),
        saved: () => follow(),
    });
    const preferencesWindow = new PreferencesWindow({
        view: () => preferences.view,
        act: (name, value) => preferences.act(name, value),
        opened: () => preferences.opened(),
    });

    const wolf = new WolfWindow();
    const tray = new TrayIcon({
        togglePanel: () => panelWindow.toggle(),
        openPanel: () => panelWindow.open(),
        showWolf: visible => (wolf.visible = visible),
        openPreferences: () => preferencesWindow.open(),
        quit: () => app.quit(),
    });

    // Takes over what the settings say. A file that cannot be read ticks nothing for
    // the user, and leaves the wolf where he is.
    function follow() {
        const read = (take, otherwise) => {
            try {
                return take();
            } catch {
                return otherwise;
            }
        };
        scanner.preselect(read(() => settings.isOn('preselect'), false));
        const position = read(() => settings.wolfPosition, null);
        if (position !== null)
            wolf.position = position;
    }
    follow();

    const notices = new Notices({
        path: places.state,
        show: notice => notify(notice, () => panelWindow.open()),
        cleanableBytes: () => scanner.advice.failure === null ? scanner.advice.cleanableBytes : 0,
    });
    const background = new BackgroundScans({
        scanner, power, busy: () => panel.busy, enabled: () => settings.isOn('backgroundScans'),
    });
    const read = async () => {
        // Null while another reading runs.
        const reading = await meters.read();
        if (!reading)
            return;
        const previous = mood.pose;
        mood = nextMood(mood, reading);
        showPose();
        panel.update(reading, mood);
        notices.consider(previous, mood, reading);
    };
    read();
    const readings = setInterval(read, READING_SECONDS * 1000);

    return {
        panel,
        panelWindow,
        preferencesWindow,
        wolf,
        tray,
        read,
        destroy() {
            clearInterval(readings);
            background.destroy();
            panel.destroy();
            scanner.destroy();
        },
    };
}

// Quitting waits for a cleanup: half a removal is worse than all of it.
function waitWithQuitting({panel, panelWindow, preferencesWindow, wolf, tray, destroy}) {
    let isWaiting = false;
    app.on('before-quit', event => {
        const {cleaned} = panel;
        // First, as an open panel takes being closed as a wish to hide it.
        panelWindow.close();
        if (cleaned === null) {
            destroy();
            return;
        }
        event.preventDefault();
        if (isWaiting)
            return;
        isWaiting = true;
        preferencesWindow.window?.close();
        tray.toolTip = 'Mitoshi finishes cleaning, then quits';
        cleaned.then(() => app.quit());
    });
    // Windows ends its session without asking the app to quit first.
    wolf.window.on('query-session-end', event => {
        if (panel.cleaned !== null)
            event.preventDefault();
    });
}

/**
 * Starts the app: the tray icon, the panel, the preferences and the wolf. What it
 * needs from the system is handed in, so tests can start it with stand-ins.
 *
 * @param {object} system
 * @param {ReturnType<import('./core/places.js').placesOn>} system.places
 * @param {ReturnType<import('./core/engine.js').appEngine>} system.engine
 * @returns {Promise<object|null>} its parts, or null when it runs already
 */
export function startApp(system) {
    registerPages();
    app.setPath('userData', system.places.browser);
    app.setAppUserModelId('io.github.tomashgombosh.Mitoshi');
    // It lives in the tray. In a packaged app Info.plist says so from the start.
    app.dock?.hide();
    if (!app.requestSingleInstanceLock()) {
        app.quit();
        return Promise.resolve(null);
    }
    // Closing the preferences must not end the app.
    app.on('window-all-closed', () => {});
    return app.whenReady().then(() => {
        // macOS copies and pastes in the preferences by the menu's shortcuts.
        Menu.setApplicationMenu(process.platform === 'darwin'
            ? Menu.buildFromTemplate([{role: 'appMenu'}, {role: 'editMenu'}, {role: 'windowMenu'}]) : null);
        const parts = build(system);
        waitWithQuitting(parts);
        // Started again by the user, who looks for the panel.
        for (const event of ['second-instance', 'activate'])
            app.on(event, () => parts.panelWindow.open());
        return parts;
    });
}
