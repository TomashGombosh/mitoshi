// The panel's promises: nothing reaches `clean` without a tick, Submit and the
// confirmation, and a cleanup that has started is never stopped.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {size} from '../../../desktop/app/core/size.js';
import {API, ATLAS, NPM_CACHE, OLD_UI, VIDEOS} from '../../app/findings.js';
import {controlsOf, standInPanel, wordsOf} from './stand-ins.js';

// On the advice screen with everything found and nothing ticked.
async function reviewing(options) {
    const all = standInPanel(options);
    all.panel.opened();
    await all.found();
    all.panel.act('review');
    return all;
}

const tick = (panel, finding, on = true) => panel.act('tick', {id: finding.id, on});
const removeButton = panel => controlsOf(panel.view).find(control => control.act === 'remove');
const titleOf = panel => wordsOf(panel.view).split('\n')[0];

test('nothing reaches the engine without a tick, Submit and the confirmation', async () => {
    const {panel, cleanups} = await reviewing();

    assert.equal(controlsOf(panel.view).find(control => control.act === 'submit').disabled, true);
    panel.act('submit');
    assert.equal(titleOf(panel), 'Review cleanup');
    // Remove is not offered here, whatever a page asks for.
    panel.act('remove', 1);
    panel.act('remove');

    tick(panel, ATLAS);
    panel.act('remove', 1);
    assert.deepEqual(cleanups(), []);

    panel.act('submit');
    assert.equal(titleOf(panel), 'Confirm removal');
    assert.deepEqual(cleanups(), []);

    const remove = removeButton(panel);
    assert.equal(remove.words, `Remove ${size(ATLAS.sizeBytes)}`);
    panel.act('remove', remove.arg);
    assert.deepEqual(cleanups(), [[ATLAS.id]]);
});

test('the confirmation lists exactly what Remove sends, in the order shown', async () => {
    const {panel, cleanups} = await reviewing();
    tick(panel, NPM_CACHE);
    tick(panel, OLD_UI);
    panel.act('submit');

    const words = wordsOf(panel.view);
    assert.equal(titleOf(panel), 'Confirm removal');
    assert.ok(words.includes('Permanent removal'), words);
    for (const {label} of [OLD_UI, NPM_CACHE])
        assert.ok(words.includes(label), label);
    for (const {label} of [ATLAS, API, VIDEOS])
        assert.ok(!words.includes(label), label);

    panel.act('remove', removeButton(panel).arg);
    assert.deepEqual(cleanups(), [[OLD_UI.id, NPM_CACHE.id]]);
});

test('what changes after Submit does not change what is removed', async () => {
    const {panel, scanner, engine, cleanups} = await reviewing();
    tick(panel, ATLAS);
    panel.act('submit');
    const {arg} = removeButton(panel);

    // A tick from elsewhere, and a scan that finds something else under the same check.
    scanner.advice.choose(NPM_CACHE, true);
    scanner.scan({background: true});
    engine.scans.at(-1).onReport({check: 'leftovers', findings: [{...ATLAS, id: `leftover:${'f'.repeat(64)}`}], errors: []});

    panel.act('remove', arg);
    assert.deepEqual(cleanups(), [[ATLAS.id]]);
});

test('only the confirmation on the screen can be confirmed', async () => {
    const {panel, cleanups} = await reviewing();
    tick(panel, ATLAS);
    panel.act('submit');
    const first = removeButton(panel).arg;
    panel.act('back');
    tick(panel, NPM_CACHE);
    panel.act('submit');
    const second = removeButton(panel).arg;
    assert.notEqual(first, second);

    for (const stale of [first, undefined, null, String(second), {number: second}, [second]])
        panel.act('remove', stale);
    assert.deepEqual(cleanups(), []);

    panel.act('remove', second);
    assert.deepEqual(cleanups(), [[ATLAS.id, NPM_CACHE.id]]);
});

test('a locked item, a reported one and an id that was never found cannot be ticked', async () => {
    const {panel, scanner, cleanups} = await reviewing();
    for (const id of [API.id, VIDEOS.id, '/', '', `leftover:${'9'.repeat(64)}`, undefined, 7])
        panel.act('tick', {id, on: true});
    for (const value of [null, undefined, 'tick', 3, []])
        panel.act('tick', value);

    assert.deepEqual(scanner.advice.selection, []);
    panel.act('submit');
    assert.equal(titleOf(panel), 'Review cleanup');
    assert.deepEqual(cleanups(), []);
});

test('a tick counts only when it says yes', async () => {
    const {panel, scanner} = await reviewing();
    for (const on of ['true', 1, {}, [], null, undefined]) {
        panel.act('tick', {id: ATLAS.id, on});
        assert.deepEqual(scanner.advice.selection, [], JSON.stringify(on));
    }
    tick(panel, ATLAS);
    assert.deepEqual(scanner.advice.selection.map(({id}) => id), [ATLAS.id]);
    tick(panel, ATLAS, false);
    assert.deepEqual(scanner.advice.selection, []);
});

test('a screen takes only what it offers, and nothing by another name', async () => {
    const {panel, cleanups, found} = standInPanel();
    panel.opened();
    await found();

    // The overview offers neither.
    tick(panel, ATLAS);
    panel.act('submit');
    panel.act('remove', 1);
    assert.equal(titleOf(panel), 'All is well');

    for (const name of ['constructor', '__proto__', 'toString', '_remove', 'closed', 'destroy', 'opened', 'view', '', null,
        undefined, 0, {}, ['review']])
        panel.act(name, 1);
    assert.equal(titleOf(panel), 'All is well');
    assert.deepEqual(cleanups(), []);
});

test('closing the panel stops a scan', () => {
    const {panel, engine} = standInPanel();
    panel.opened();
    const [scan] = engine.scans;
    assert.equal(scan.stopped, false);
    panel.closed();
    assert.equal(scan.stopped, true);
});

test('a cleanup that has started cannot be stopped, and is waited for', async () => {
    const {panel, engine, poses, settle} = await reviewing();
    tick(panel, ATLAS);
    panel.act('submit');
    panel.act('remove', removeButton(panel).arg);

    assert.equal(titleOf(panel), 'Cleaning');
    assert.deepEqual(controlsOf(panel.view).map(({act}) => act), ['menu'], 'nothing to press but the menu');
    assert.deepEqual(poses, ['patrol']);
    const {cleaned} = panel;
    assert.ok(cleaned instanceof Promise);

    // Nothing the page or the app can do ends it.
    for (const name of ['back', 'done', 'check', 'review', 'submit', 'remove'])
        panel.act(name, 1);
    panel.closed();
    panel.opened();
    panel.destroy();
    assert.equal(panel.busy, true);
    assert.equal(engine.calls.filter(([name]) => name === 'clean').length, 1);
    assert.equal(engine.scans.length, 1, 'and no scan starts meanwhile');
    let ended = false;
    cleaned.then(() => {
        ended = true;
    });
    await settle();
    assert.equal(ended, false);

    engine.cleanup.onProgress({event: 'removed', id: ATLAS.id, label: ATLAS.label, freedBytes: ATLAS.sizeBytes});
    engine.cleanup.onProgress({event: 'done', removed: [{id: ATLAS.id, label: ATLAS.label, freedBytes: ATLAS.sizeBytes}],
        skipped: [], freedBytes: ATLAS.sizeBytes, errors: []});
    engine.cleanup.finish();
    await cleaned;
    assert.equal(panel.cleaned, null);
    assert.equal(titleOf(panel), `${size(ATLAS.sizeBytes)} freed`);
    assert.deepEqual(poses, ['patrol', 'play']);

    panel.act('done');
    assert.deepEqual(poses, ['patrol', 'play', null]);
    assert.equal(engine.scans.length, 2, 'Done looks again');
    panel.destroy();
});

test('the advice is forgotten when a cleanup starts, so a restart cannot bring back what is gone', async () => {
    const {panel, scanner, store} = await reviewing();
    tick(panel, ATLAS);
    panel.act('submit');
    assert.equal(store.cleared, 0);
    panel.act('remove', removeButton(panel).arg);
    assert.equal(store.cleared, 1);
    assert.deepEqual(scanner.advice.findings, []);
});

test('a cleanup that fails says so, and the wolf does not play', async () => {
    const {panel, engine, poses} = await reviewing();
    tick(panel, ATLAS);
    panel.act('submit');
    panel.act('remove', removeButton(panel).arg);
    const {cleaned} = panel;
    engine.cleanup.fail(new Error('The engine stopped'));
    // It settles without failing, so quitting can wait for it.
    assert.equal(await cleaned, undefined);
    assert.ok(wordsOf(panel.view).includes('The engine stopped'), wordsOf(panel.view));
    assert.deepEqual(poses, ['patrol', null]);
});

test('a confirmation left open is asked for again', async () => {
    const {panel, cleanups} = await reviewing();
    tick(panel, ATLAS);
    panel.act('submit');
    const {arg} = removeButton(panel);
    panel.closed();
    panel.opened();
    assert.equal(titleOf(panel), 'Review cleanup');
    panel.act('remove', arg);
    assert.deepEqual(cleanups(), []);
});

test('opening looks again only when the last look is older than five minutes', async () => {
    let now = 1000;
    const {panel, engine, found} = standInPanel({now: () => now});
    panel.opened();
    await found();
    panel.closed();

    now += 5 * 60;
    panel.opened();
    assert.equal(engine.scans.length, 1);
    panel.closed();

    now += 1;
    panel.opened();
    assert.equal(engine.scans.length, 2);
    // A clock set back makes the last look no fresher.
    await found();
    panel.closed();
    now -= 3600;
    panel.opened();
    assert.equal(engine.scans.length, 3);
    panel.destroy();
});

test('a folder is opened by its id, and only one the engine reported with a path', async () => {
    const {panel, desktop} = await reviewing();
    panel.act('openFolder', ATLAS.id);
    panel.act('openFolder', '/etc');
    panel.act('openFolder', {path: '/etc'});
    assert.deepEqual(desktop.opened, []);
    panel.act('openFolder', VIDEOS.id);
    assert.deepEqual(desktop.opened, [VIDEOS.details.path]);
    assert.equal(desktop.closed, 1);
});

test('Explain shows the request first and says when it is off', async () => {
    const off = await reviewing();
    off.panel.act('explain', ATLAS.id);
    assert.ok(wordsOf(off.panel.view).includes('AI explanations are off. Set up a provider in Preferences to use them.'));
    off.panel.act('explain', ATLAS.id);
    assert.ok(!wordsOf(off.panel.view).includes('AI explanations are off'));

    const on = await reviewing({explanations: {provider: 'OpenRouter', model: 'openrouter/free'}});
    on.panel.act('explain', ATLAS.id);
    const words = wordsOf(on.panel.view);
    assert.ok(words.includes('What will be sent to OpenRouter'), words);
    assert.deepEqual(controlsOf(on.panel.view).filter(({act}) => act === 'send').map(({arg}) => arg), [ATLAS.id]);
    // Leaving the screen discards it.
    on.panel.act('back');
    on.panel.act('review');
    assert.ok(!wordsOf(on.panel.view).includes('What will be sent'));
});

test('the screens say what the panel in GNOME says', async () => {
    const {panel, found} = standInPanel();
    assert.equal(titleOf(panel), 'All is well');
    panel.opened();
    assert.ok(wordsOf(panel.view).includes('Looking for files you can clean…'));
    panel.update({cpu: 24, memoryAvailable: 40, memory: {totalBytes: 16e9, availableBytes: 6.4e9},
        disk: {usedBytes: 150e9, freeBytes: 100e9, usedPercent: 60}}, {pose: 'watch', reasons: []});
    await found();

    const overview = wordsOf(panel.view);
    for (const words of ['Processor', '24%', 'Memory', `${size(9.6e9)} of ${size(16e9)}`, 'Disk',
        `${size(150e9)} of ${size(250e9)}`, 'Checked just now', 'Review advice', 'Menu'])
        assert.ok(overview.includes(words), `${words} in:\n${overview}`);

    panel.act('review');
    const advice = wordsOf(panel.view);
    for (const words of ['Review cleanup', 'Check again', 'Git worktrees', 'Locked · in use by Node.js', 'Permanent',
        'Needs rebuilding', 'Safe', 'Manual review', 'Nothing selected', 'Back', 'Submit'])
        assert.ok(advice.includes(words), `${words} in:\n${advice}`);
    panel.destroy();
});
