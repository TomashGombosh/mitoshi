/* global global */
// Uses the installed extension inside a throwaway GNOME Shell: real key presses,
// real scans and real removals, of files made here. scripts/test-extension.sh
// passes this to the Shell as its automation script; it must never run in a
// signed-in session.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {saveWolfPosition} from '../../extension/engine/adapters/config.js';
import {readText} from '../../extension/engine/adapters/folders.js';
import {output} from '../../extension/engine/adapters/run.js';
import {WOLF_POSITIONS, wolfPlace} from '../../extension/engine/domain/settings.js';
import {HELPER_DOWNLOAD} from '../../extension/engine/domain/system.js';
import {fakePodman, sleep, until, watches, withRepository, write} from '../fixture.js';
import {assertEqual} from '../harness.js';

const UUID = 'mitoshi-cleaner@tomashgombosh.github.io';
const HOME = GLib.get_home_dir();
const SETTINGS = `${GLib.get_user_config_dir()}/mitoshi-cleaner`;
const TRASH = `${GLib.get_user_data_dir()}/Trash`;

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);

async function step(name, action) {
    await action();
    print(`ok   ${name}`);
}

// ----- What is on the screen -----

const actorsIn = actor => [actor, ...actor.get_children().flatMap(actorsIn)];
const menu = () => Main.panel.statusArea[UUID].menu;
const shown = () => actorsIn(menu().actor).filter(actor => actor.mapped);
const nameOf = actor => actor.label_actor?.text ?? actor.label;
const texts = () => shown().filter(actor => actor instanceof St.Label).map(label => label.text);
const says = text => texts().some(line => line.includes(text));
const control = name => shown().find(actor => actor.can_focus && nameOf(actor) === name);
const ticks = () => Object.fromEntries(shown()
    .filter(actor => actor instanceof St.Button && actor.toggle_mode && actor.has_style_class_name('check-box'))
    .map(box => [nameOf(box), box.checked]));
// The item in the list that holds this text.
const itemWith = text => shown().find(actor => actor.has_style_class_name?.('mitoshi-item') &&
    actorsIn(actor).some(child => child instanceof St.Label && child.text === text));

const isWolfPicture = actor => actor instanceof St.Icon && Boolean(actor.gicon?.file?.get_path().includes('/wolf/'));
const wolves = () => Main.layoutManager.uiGroup.get_children()
    .filter(actor => actor.get_children().some(isWolfPicture));

/** Whether the wolf fills this corner of what the top bar and dock leave free on the main display. */
function standsIn(position) {
    const [wolf] = wolves();
    const {x, y, width, height} = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
    const [vertical, horizontal] = position.split('-');
    return (horizontal === 'left' ? wolf.x === x : wolf.x + wolf.width === x + width) &&
        (vertical === 'top' ? wolf.y === y : wolf.y + wolf.height === y + height);
}

function assertClicksPass() {
    const [wolf] = wolves();
    const [x, y] = wolf.get_transformed_position();
    const [width, height] = wolf.get_transformed_size();
    const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x + width / 2, y + height / 2);
    assertEqual(wolf.contains(hit), false);
}

// ----- The user's hands -----

function virtualDevice(type) {
    // GNOME 50 reaches the backend through the stage, GNOME 46 through Clutter.
    const backend = global.stage.context?.get_backend?.() ?? Clutter.get_default_backend();
    return backend.get_default_seat().create_virtual_device(type);
}

const virtualKeyboard = () => virtualDevice(Clutter.InputDeviceType.KEYBOARD_DEVICE);

async function tap(keyboard, key) {
    for (const state of [Clutter.KeyState.PRESSED, Clutter.KeyState.RELEASED])
        keyboard.notify_keyval(GLib.get_monotonic_time(), key, state);
    await sleep(100);
}

/** A mouse or a finger. Both go down at a point, move to others and go up. */
async function mouse() {
    const device = virtualDevice(Clutter.InputDeviceType.POINTER_DEVICE);
    const now = () => GLib.get_monotonic_time();
    const button = state => device.notify_button(now(), Clutter.BUTTON_PRIMARY, state);
    // It starts in the hot corner, whose barriers keep its first move on the top bar. Once
    // a menu is open, that would switch to the menu of the button it passes.
    for (const x of [300, 310]) {
        device.notify_absolute_motion(now(), x, 600);
        await sleep(100);
    }
    return {
        down: ({x, y}) => {
            device.notify_absolute_motion(now(), x, y);
            button(Clutter.ButtonState.PRESSED);
        },
        to: ({x, y}) => device.notify_absolute_motion(now(), x, y),
        up: () => button(Clutter.ButtonState.RELEASED),
    };
}

function finger() {
    const device = virtualDevice(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const now = () => GLib.get_monotonic_time();
    return {
        down: ({x, y}) => device.notify_touch_down(now(), 0, x, y),
        to: ({x, y}) => device.notify_touch_motion(now(), 0, x, y),
        up: () => device.notify_touch_up(now(), 0),
    };
}

async function click(pointer, point) {
    pointer.down(point);
    await sleep(50);
    pointer.up();
    await sleep(100);
}

/** Presses a control as someone using only the keyboard would. */
async function press(keyboard, name) {
    const target = await until(`"${name}" to be ready`, () => {
        const found = control(name);
        return found?.reactive && found;
    });
    target.grab_key_focus();
    await tap(keyboard, Clutter.KEY_Return);
}

// ----- Moving the wolf -----

const settingsText = () => readText(`${SETTINGS}/config.json`);
const savedPosition = () => JSON.parse(settingsText()).wolfPosition;
const placeOfWolf = () => (({x, y}) => ({x, y}))(wolves()[0]);
const offsetBy = ({x, y}, across, down) => ({x: x + across, y: y + down});
// Where he is held: not in the middle, to see that he does not jump there.
const GRIP = [90, 120];
const covers = () => Main.uiGroup.get_children()
    .filter(actor => actor.get_children().some(child => child.has_style_class_name?.('mitoshi-move-frame')));

/** The menu item, used with the keyboard. Its Enter key must not drop him at once. */
async function startMoving(keyboard) {
    await openMenu();
    await press(keyboard, 'Move Mitoshi');
    await until('the wolf to be ready', () => covers().length === 1);
    assertEqual([menu().isOpen, Main.modalCount], [false, 1]);
}

/** Holds him and takes him to `place`, without letting go. */
async function carry(pointer, place) {
    const from = placeOfWolf();
    pointer.down(offsetBy(from, ...GRIP));
    await sleep(50);
    for (const part of [0.3, 0.7, 1]) {
        pointer.to(offsetBy(from, GRIP[0] + (place.x - from.x) * part, GRIP[1] + (place.y - from.y) * part));
        await sleep(50);
    }
}

function assertNotMoving() {
    assertEqual([covers().length, Main.modalCount], [0, 0]);
    assertClicksPass();
}

/** Makes the other monitor the primary one, as Ubuntu's display settings do. */
async function switchPrimaryMonitor() {
    const name = 'org.gnome.Mutter.DisplayConfig';
    const call = (method, parameters) => new Promise((resolve, reject) => {
        Gio.DBus.session.call(name, '/org/gnome/Mutter/DisplayConfig', name, method, parameters, null,
            Gio.DBusCallFlags.NONE, -1, null, (bus, answer) => {
                try {
                    resolve(bus.call_finish(answer).recursiveUnpack());
                } catch (error) {
                    reject(error);
                }
            });
    });
    const [serial, monitors, layout] = await call('GetCurrentState', null);
    const modeOf = connector => monitors.find(([[other]]) => other === connector)[1]
        .find(mode => mode.at(-1)['is-current'])[0];
    // Not by the layout's own flag: after one change, GNOME 50 sets it on both.
    const {x: mainX, y: mainY} = Main.layoutManager.primaryMonitor;
    const TEMPORARY = 1;
    await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, TEMPORARY,
        layout.map(([x, y, scale, transform, , [[connector]]]) =>
            [x, y, scale, transform, x !== mainX || y !== mainY, [[connector, modeOf(connector), {}]]]), {}]));
}

// ----- The extension -----

const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
const stateIs = state => Main.extensionManager.lookup(UUID)?.state === state;

async function turnOn() {
    Main.extensionManager.enableExtension(UUID);
    await until('Mitoshi to turn on', () => stateIs(ExtensionState.ACTIVE));
}

async function openMenu() {
    menu().open();
    await until('the menu to open', () => shown().length > 0);
}

const scanned = () => until('the scan to finish', () => says('Checked just now'));
const listed = () => until('the list of items', () => says('Review cleanup') && Object.keys(ticks()).length > 0);

// Engines the panel started, and the ones those started.
function engines() {
    const script = `${Main.extensionManager.lookup(UUID).path}/engine/main.js`;
    return output(['ps', '-eo', 'args']).split('\n').filter(line => line.includes(script));
}

const scanning = () => engines().some(line => line.includes('scan --each'));
const cleaning = () => engines().some(line => line.includes('clean --each'));

// What the lock screen does to extensions.
async function lock() {
    Main.sessionMode.pushMode('unlock-dialog');
    await until('Mitoshi to turn off', () => stateIs(ExtensionState.INACTIVE));
}

async function unlock() {
    Main.sessionMode.popMode('unlock-dialog');
    await until('Mitoshi to turn on', () => stateIs(ExtensionState.ACTIVE));
}

async function confirm(keyboard) {
    await press(keyboard, 'Submit');
    const remove = await until('the Remove button', () => shown().find(actor => nameOf(actor)?.startsWith('Remove ')));
    await press(keyboard, nameOf(remove));
}

async function assertGone() {
    assertEqual([Main.panel.statusArea[UUID] === undefined, wolves().length, watches(SETTINGS)], [true, 0, false]);
    await until('the scan to stop', () => !scanning(), 1);
    // A check it had started only reads, and ends by itself.
    await until('every engine to end', () => engines().length === 0);
}

const saveSettings = settings => write(`${SETTINGS}/config.json`,
    JSON.stringify({backgroundScans: false, ...settings}));

/** Things to find: some to remove, some to keep, some locked. */
function fillHome({root, projects, app, addMergedWorktree}) {
    write(`${HOME}/.npm/_cacache/content`, 'npm'.repeat(5000));
    write(`${HOME}/.gradle/caches/content`, 'gradle'.repeat(5000));
    write(`${TRASH}/files/old.txt`, 'old'.repeat(5000));
    write(`${TRASH}/info/old.txt.trashinfo`, '[Trash Info]');

    write(`${app}/.git/info/exclude`, 'node_modules\n.env.local\n');
    write(`${app}/package.json`, '{}');
    write(`${app}/node_modules/module/index.js`, 'module');
    const worktree = addMergedWorktree('fix');
    write(`${worktree}/.env.local`, 'SECRET=stand-in');
    saveSettings({projectFolders: [projects]});

    // Stand-ins, so nothing outside the throwaway folders is asked about, let alone removed.
    fakePodman(`${root}/bin`);
    write(`${root}/bin/snap`, '#!/bin/sh\nif [ -e "$(dirname "$0")/slow" ]; then sleep 5; fi\necho "Name  Version  Rev  Tracking  Publisher  Notes"\n');
    write(`${root}/bin/gh`, '#!/bin/sh\nif [ -e "$(dirname "$0")/slow-gh" ]; then sleep 4; fi\nexit 1\n');
    write(`${root}/bin/browser`, `#!/bin/sh\nprintf %s "$1" > "${root}/visited"\n`);
    output(['chmod', '755', `${root}/bin/snap`, `${root}/bin/gh`, `${root}/bin/browser`]);
    write(`${GLib.get_user_data_dir()}/applications/stand-in.desktop`,
        `[Desktop Entry]\nType=Application\nName=Stand-in\nExec=${root}/bin/browser %u\nMimeType=x-scheme-handler/https;\n`);
    write(`${GLib.get_user_config_dir()}/mimeapps.list`,
        '[Default Applications]\nx-scheme-handler/https=stand-in.desktop\n');
    write(`${root}/system/var/cache/apt/archives/stand-in_1.0_all.deb`, 'package');
    GLib.setenv('PATH', `${root}/bin:${GLib.getenv('PATH')}`, true);
    GLib.setenv('MITOSHI_SYSTEM_ROOT', `${root}/system`, true);
    return worktree;
}

const usePanel = () => withRepository(async repo => {
    const worktree = fillHome(repo);
    const keyboard = virtualKeyboard();
    const removable = [`${HOME}/.npm/_cacache`, `${TRASH}/files/old.txt`, worktree];
    const kept = [`${HOME}/.gradle/caches/content`, `${repo.app}/node_modules/module/index.js`];

    await step('one wolf and one top-bar menu appear', async () => {
        await turnOn();
        assertEqual([wolves().length, Boolean(Main.panel.statusArea[UUID])], [1, true]);
    });

    await step('clicks on the wolf reach what is behind him', async () => {
        await until('the wolf to be drawn', () => wolves()[0].get_transformed_size()[0] > 0);
        assertClicksPass();
    });

    await step('the wolf starts in the bottom right and follows the primary monitor', async () => {
        const before = Main.layoutManager.primaryIndex;
        assertEqual(standsIn('bottom-right'), true);
        await switchPrimaryMonitor();
        await until('the primary monitor to change', () => Main.layoutManager.primaryIndex !== before);
        await until('the wolf to follow', () => standsIn('bottom-right'));
    });

    await step('the wolf moves to each corner as it is saved, and clicks still pass through him', async () => {
        for (const position of [...WOLF_POSITIONS].reverse()) {
            saveWolfPosition(position);
            await until(`the wolf to move to the ${position}`, () => standsIn(position), 5);
            await sleep(100);
            assertClicksPass();
        }
    });

    await step('the wolf keeps his corner when a dock appears and the primary monitor changes', async () => {
        saveWolfPosition('top-left');
        await until('the wolf to move', () => standsIn('top-left'), 5);
        const {x, y, height} = Main.layoutManager.primaryMonitor;
        assertEqual([wolves()[0].x, wolves()[0].y > y], [x, true]);
        const dock = new St.Widget({x, y, width: 70, height});
        Main.layoutManager.addChrome(dock, {affectsStruts: true});
        await until('the wolf to make room for the dock', () => wolves()[0].x === x + 70 && standsIn('top-left'), 5);
        dock.destroy();
        await until('the wolf to return', () => wolves()[0].x === x && standsIn('top-left'), 5);

        const before = Main.layoutManager.primaryIndex;
        await switchPrimaryMonitor();
        await until('the primary monitor to change', () => Main.layoutManager.primaryIndex !== before);
        await until('the wolf to follow', () => wolves()[0].x !== x && standsIn('top-left'), 5);
    });

    const hand = await mouse();
    const area = () => Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
    const middle = () => ({x: area().x + 400, y: area().y + 200});

    // A new session starts in the overview, which holds the input too.
    await until('the overview to close', () => {
        if (Main.overview.visible)
            Main.overview.hide();
        return !Main.overview.visible && Main.modalCount === 0;
    });

    await step('the user drags the wolf to any place, and clicks reach what is behind him before and after', async () => {
        let clicks = 0;
        const behind = new St.Button({...middle(), width: 256, height: 256});
        behind.connect('clicked', () => clicks++);
        Main.uiGroup.insert_child_below(behind, wolves()[0]);
        const others = {...JSON.parse(settingsText()), wolfPosition: undefined};
        for (const pointer of [hand, finger()]) {
            saveWolfPosition('top-left');
            await until('the wolf to be in his corner', () => standsIn('top-left'), 5);
            await startMoving(keyboard);
            await carry(pointer, middle());
            assertEqual([placeOfWolf(), savedPosition()], [middle(), 'top-left']);
            pointer.up();
            await until('the place to be saved', () => typeof savedPosition() === 'object', 5);
            const {x, y} = savedPosition();
            assertEqual([wolfPlace({x, y}, area(), 256), {...JSON.parse(settingsText()), wolfPosition: undefined}],
                [middle(), others]);
            // The watch reports the save back.
            await sleep(500);
            assertEqual(placeOfWolf(), middle());
            assertNotMoving();
        }
        assertEqual(clicks, 0);
        await click(hand, offsetBy(middle(), ...GRIP));
        assertEqual(clicks, 1);
        behind.destroy();
    });

    await step('dragged past the edges he stops at them, and in a corner he gets its name', async () => {
        for (const [across, down, corner] of [[5000, 5000, 'bottom-right'], [-5000, -5000, 'top-left']]) {
            await startMoving(keyboard);
            await carry(hand, offsetBy(placeOfWolf(), across, down));
            assertEqual(standsIn(corner), true);
            hand.up();
            await until('the corner to be saved', () => savedPosition() === corner, 5);
            assertNotMoving();
        }
    });

    await step('Esc, a click elsewhere, a dock or a password prompt puts him back, and nothing is saved', async () => {
        await startMoving(keyboard);
        await carry(hand, middle());
        hand.up();
        await until('the place to be saved', () => typeof savedPosition() === 'object', 5);
        const before = settingsText();
        const start = placeOfWolf();
        const elsewhere = offsetBy(start, 300, 40);
        let extra = null;
        const {x, y, height} = Main.layoutManager.primaryMonitor;
        for (const [name, end] of [
            ['Esc', () => tap(keyboard, Clutter.KEY_Escape)],
            ['a dock', () => {
                extra = new St.Widget({x, y, width: 70, height});
                Main.layoutManager.addChrome(extra, {affectsStruts: true});
            }],
            ['a prompt', () => {
                extra = new St.Widget({reactive: true});
                Main.uiGroup.add_child(extra);
                Main.pushModal(extra);
            }],
        ]) {
            await startMoving(keyboard);
            await carry(hand, elsewhere);
            assertEqual([name, placeOfWolf()], [name, elsewhere]);
            await end();
            await until(`${name} to end the move`, () => covers().length === 0, 5);
            extra?.destroy();
            extra = null;
            hand.up();
            await until(`the wolf to be back after ${name}`, () => same(placeOfWolf(), start), 5);
            assertNotMoving();
        }

        await startMoving(keyboard);
        await tap(keyboard, Clutter.KEY_Right);
        await click(hand, offsetBy(start, -50, 10));
        assertEqual(placeOfWolf(), start);
        assertNotMoving();
        await sleep(300);
        assertEqual(settingsText(), before);
    });

    await step('a click on him, a held Enter key or a new workspace does not end the move', async () => {
        const start = placeOfWolf();
        await startMoving(keyboard);
        await click(hand, offsetBy(start, ...GRIP));
        assertEqual([covers().length, placeOfWolf()], [1, start]);
        await carry(hand, offsetBy(start, 100, 0));
        global.workspace_manager.append_new_workspace(false, global.get_current_time());
        await sleep(200);
        assertEqual([covers().length, placeOfWolf()], [1, offsetBy(start, 100, 0)]);
        await tap(keyboard, Clutter.KEY_Escape);
        hand.up();

        await openMenu();
        const item = control('Move Mitoshi');
        item.grab_key_focus();
        keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Return, Clutter.KeyState.PRESSED);
        await sleep(1200);
        assertEqual(covers().length, 1);
        keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Return, Clutter.KeyState.RELEASED);
        await tap(keyboard, Clutter.KEY_Escape);
        assertNotMoving();
    });

    await step('the arrow keys and Enter move him too', async () => {
        const start = placeOfWolf();
        await startMoving(keyboard);
        for (const key of [Clutter.KEY_Right, Clutter.KEY_Right, Clutter.KEY_Down, Clutter.KEY_Left, Clutter.KEY_Up, Clutter.KEY_Up])
            await tap(keyboard, key);
        const before = savedPosition();
        assertEqual(placeOfWolf(), offsetBy(start, 24, -24));
        await tap(keyboard, Clutter.KEY_Return);
        assertEqual(placeOfWolf(), offsetBy(start, 24, -24));
        assertNotMoving();
        await until('the place to be saved', () => !same(savedPosition(), before), 5);
    });

    await step('a place that cannot be saved is undone, and the settings file stays as it is', async () => {
        const before = settingsText();
        const start = placeOfWolf();
        write(`${SETTINGS}/config.json`, '{not json');
        await startMoving(keyboard);
        await tap(keyboard, Clutter.KEY_Right);
        await tap(keyboard, Clutter.KEY_Return);
        await until('the wolf to be put back', () => same(placeOfWolf(), start), 5);
        await until('the reason', () => Main.messageTray.getSources()
            .some(source => source.notifications.some(({title}) => title.includes('could not be saved'))), 5);
        assertEqual(settingsText(), '{not json');
        write(`${SETTINGS}/config.json`, before);
    });

    await step('a dropped wolf makes room for a dock, and a hidden one cannot be moved', async () => {
        const position = savedPosition();
        const start = placeOfWolf();
        const {x, y, height} = Main.layoutManager.primaryMonitor;
        const dock = new St.Widget({x, y, width: 270, height});
        Main.layoutManager.addChrome(dock, {affectsStruts: true});
        await until('the wolf to make room', () => area().x === x + 270 &&
            same(placeOfWolf(), wolfPlace(position, area(), 256)), 5);
        dock.destroy();
        await until('the wolf to return', () => same(placeOfWolf(), start), 5);
        assertEqual(savedPosition(), position);

        await openMenu();
        for (const visible of [false, true]) {
            control('Show Mitoshi').grab_key_focus();
            await tap(keyboard, Clutter.KEY_space);
            assertEqual([wolves()[0].visible, Boolean(control('Move Mitoshi')?.reactive)], [visible, visible]);
        }
        menu().close();
    });

    await step('locking while he is dragged gives the input back and saves nothing', async () => {
        const before = settingsText();
        const start = placeOfWolf();
        await startMoving(keyboard);
        await carry(hand, offsetBy(start, 150, 50));
        await lock();
        assertEqual([covers().length, Main.modalCount], [0, 0]);
        await assertGone();
        hand.up();
        await unlock();
        await until('the wolf to be back in his place', () => same(placeOfWolf(), start), 5);
        assertNotMoving();
        assertEqual(settingsText(), before);
        // For the steps that follow.
        saveWolfPosition('top-left');
        await until('the wolf to move', () => standsIn('top-left'), 5);
    });

    await step('opening the menu scans, and permanent or locked items start unticked', async () => {
        await openMenu();
        await scanned();
        await press(keyboard, 'Review advice');
        await listed();
        assertEqual(ticks(), {'app: fix': false, 'Gradle cache': true, 'npm cache': true, 'Trash (1 item)': false});
        for (const locked of ['app: node_modules', 'Downloaded package files (1)']) {
            const lines = actorsIn(itemWith(locked)).filter(actor => actor instanceof St.Label).map(({text}) => text);
            assertEqual([locked, lines.some(line => line.startsWith('Locked · '))], [locked, true]);
        }
    });

    await step('with ticking turned off, or settings that cannot be read, nothing starts ticked', async () => {
        const settings = {projectFolders: [repo.projects]};
        const ticked = () => Object.values(ticks()).filter(Boolean).length;
        assertEqual(control('Submit').reactive, true);
        for (const off of [{...settings, preselect: false}, {...settings, preselect: 'no'}]) {
            saveSettings(off);
            await until('the ticks to go', () => Object.keys(ticks()).length === 4 && ticked() === 0, 5);
            assertEqual([says('Every item starts unchecked.'), says('Nothing selected'), control('Submit').reactive],
                [true, true, false]);
            saveSettings(settings);
            await until('the ticks to return', () => ticked() === 2, 5);
        }
        assertEqual([says('Permanent items start unchecked.'), control('Submit').reactive], [true, true]);
    });

    await step('without the helper, the panel says how to get it and opens its page', async () => {
        assertEqual(says('Set up the optional helper'), true);
        await press(keyboard, 'Get the helper');
        const visited = `${repo.root}/visited`;
        await until('the browser to open', () => exists(visited) && readText(visited) !== '');
        assertEqual(readText(visited), HELPER_DOWNLOAD);
        await openMenu();
        await listed();
    });

    await step('Explain starts off and sends nothing', async () => {
        await press(keyboard, 'Explain');
        await until('the Explain note', () => says('AI explanations are off.'));
        assertEqual(control('Send') === undefined, true);
        await press(keyboard, 'Explain');
        await until('the Explain note to close', () => !says('AI explanations are off.'));
    });

    await step('Explain shows the request before anything is sent, and Cancel closes it', async () => {
        saveSettings({projectFolders: [repo.projects], explanations: {provider: 'OpenRouter', model: 'stand-in/model'}});
        await press(keyboard, 'Explain');
        await until('the preview', () => says('What will be sent to OpenRouter'));
        const body = JSON.parse(texts().find(line => line.startsWith('{')));
        assertEqual([body.model, body.messages.length], ['stand-in/model', 1]);
        assertEqual([HOME, repo.root].filter(path => body.messages[0].content.includes(path)), []);
        assertEqual(Boolean(control('Send')), true);
        await press(keyboard, 'Cancel');
        await until('the preview to close', () => !says('What will be sent to'));
        assertEqual(says('Asking for an explanation'), false);
    });

    await step('leaving the confirmation removes nothing', async () => {
        for (const name of ['Gradle cache', 'app: fix', 'Trash (1 item)'])
            await press(keyboard, name);
        await press(keyboard, 'Submit');
        await until('the confirmation', () => says('Confirm removal'));
        assertEqual(['app: fix', 'npm cache', 'Trash (1 item)', '.env.local', 'Permanent removal'].filter(text => !says(text)), []);
        assertEqual(says('Gradle cache'), false);
        await press(keyboard, 'Back');
        await listed();
        assertEqual(ticks(), {'app: fix': true, 'Gradle cache': false, 'npm cache': true, 'Trash (1 item)': true});
        assertEqual([...removable, ...kept].filter(path => !exists(path)), []);
    });

    await step('confirming removes exactly the ticked items', async () => {
        await confirm(keyboard);
        await until('the cleanup to finish', () => says('Cleanup finished.'));
        assertEqual(says('Skipped'), false);
        assertEqual(removable.filter(exists), []);
        assertEqual(kept.filter(path => !exists(path)), []);
        // The checkout goes; its branch stays.
        assertEqual(repo.git(repo.app, 'branch', '--list', 'fix', '--format=%(refname:short)'), 'fix');
    });

    await step('light and dark styles both apply', async () => {
        const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        await press(keyboard, 'Done');
        await scanned();
        const colour = () => shown().find(actor => actor.has_style_class_name?.('mitoshi-card'))
            .get_theme_node().get_background_color().to_string();
        // The Shell is dark unless the user asks for light.
        const dark = colour();
        settings.set_string('color-scheme', 'prefer-light');
        await until('the light style', () => colour() !== dark);
        settings.set_string('color-scheme', 'prefer-dark');
        await until('the dark style', () => colour() === dark);
    });

    await step('Preferences opens its window', async () => {
        await press(keyboard, 'Preferences');
        const window = await until('the preferences window', () => global.get_window_actors()
            .map(actor => actor.meta_window).find(({title}) => title === 'Mitoshi Cleaner'));
        window.delete(global.get_current_time());
        await until('the preferences window to close', () => global.get_window_actors().length === 0);
    });

    await step('locking during a scan stops it, and unlocking brings back one wolf', async () => {
        await openMenu();
        await press(keyboard, 'Review advice');
        write(`${repo.root}/bin/slow`, '');
        await press(keyboard, 'Check again');
        await until('the scan to start', scanning);
        saveWolfPosition('bottom-left');
        await lock();
        await assertGone();
        await unlock();
        assertEqual(wolves().length, 1);
        await until('the wolf to be back in his corner', () => standsIn('bottom-left'), 5);
        GLib.unlink(`${repo.root}/bin/slow`);
    });

    await step('locking during a cleanup lets it finish, and what it removed is not listed again', async () => {
        const second = repo.addMergedWorktree('second');
        await openMenu();
        await press(keyboard, 'Review advice');
        await press(keyboard, 'Check again');
        await until('the new worktree', () => 'app: second' in ticks() && control('Check again').reactive);
        await press(keyboard, 'app: second');
        await until('the tick', () => ticks()['app: second']);
        // Asked about the worktree again before it is removed.
        write(`${repo.root}/bin/slow-gh`, '');
        await confirm(keyboard);
        await until('the cleanup to start', cleaning);
        await lock();
        assertEqual([exists(second), cleaning()], [true, true]);
        await unlock();
        await until('the cleanup to finish', () => !cleaning());
        assertEqual(exists(second), false);
        GLib.unlink(`${repo.root}/bin/slow-gh`);

        await openMenu();
        await scanned();
        await press(keyboard, 'Review advice');
        await until('the advice', () => says('Review cleanup'));
        assertEqual(says('app: second'), false);
        menu().close();
    });

    await step('turning off leaves nothing behind', async () => {
        assertEqual(watches(SETTINGS), true);
        Main.extensionManager.disableExtension(UUID);
        await until('Mitoshi to turn off', () => stateIs(ExtensionState.INACTIVE));
        await assertGone();
        // Nobody is left to hear of this.
        saveWolfPosition('top-right');
        await sleep(500);
    });
});

/** The Shell calls this while it starts. */
export async function init() {
    try {
        if (!GLib.getenv('MITOSHI_THROWAWAY_SHELL'))
            throw new Error('Run this through scripts/test-extension.sh, never in a signed-in session');
        await until('the Shell to start', () => !Main.layoutManager._startingUp);
        await usePanel();
        global.context.terminate();
    } catch (error) {
        print(`FAIL ${error.message}\n${error.stack}`);
        if (Main.panel.statusArea[UUID])
            print(`The panel showed: ${JSON.stringify(texts())}`);
        Meta.exit(Meta.ExitCode.ERROR);
    }
}

// The Shell wants this too, and ends when it is done. GNOME 50 may finish starting
// before it listens for that, and then never calls it, so `init` does the work.
export const run = () => new Promise(() => {});
