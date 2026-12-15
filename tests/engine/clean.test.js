import {clean} from '../../extension/engine/app/clean.js';
import {assertEqual, assertFails, test} from '../harness.js';

const finding = (id, blockers = []) => ({id: `x:${id}`, label: id.toUpperCase(), kind: 'rebuildable', blockers});

function fakeCleaner(findings, remove) {
    const removals = [];
    return {
        name: 'fake',
        prefix: 'x',
        removals,
        scan: () => ({findings, errors: []}),
        remove(item) {
            removals.push(item.id);
            return remove(item);
        },
    };
}

const succeed = () => ({removed: true, freedBytes: 5});

test('clean removes each ticked item once and adds up the space', async () => {
    const cleaner = fakeCleaner([finding('a'), finding('b'), finding('c')], succeed);
    const report = await clean([cleaner], ['x:a', 'x:b', 'x:a']);

    assertEqual(cleaner.removals, ['x:a', 'x:b']);
    assertEqual(report.removed.map(item => item.label), ['A', 'B']);
    assertEqual(report.freedBytes, 10);
});

test('clean never asks to remove a blocked or unknown item', async () => {
    const cleaner = fakeCleaner([finding('busy', ['in use', 'not merged'])], succeed);
    const report = await clean([cleaner], ['x:busy', 'x:gone']);

    assertEqual(cleaner.removals, []);
    assertEqual(report.skipped, [
        {id: 'x:busy', label: 'BUSY', reason: 'in use, not merged'},
        {id: 'x:gone', reason: 'not found: it changed or was removed since the scan'},
    ]);
});

test('a refusal or failure is reported and the rest still run', async () => {
    const cleaner = fakeCleaner([finding('a'), finding('b'), finding('c')], item => {
        if (item.id === 'x:a')
            throw new Error('permission denied');
        return item.id === 'x:b' ? {removed: false, reason: 'in use'} : succeed();
    });
    const report = await clean([cleaner], ['x:a', 'x:b', 'x:c']);

    assertEqual(report.skipped.map(item => item.reason), ['permission denied', 'in use']);
    assertEqual(report.removed.map(item => item.id), ['x:c']);
    assertEqual(report.freedBytes, 5);
});

test('only the cleaners that own a ticked id look again', async () => {
    const wanted = fakeCleaner([finding('a')], succeed);
    const other = {name: 'slow', prefix: 'slow', scan: () => {
        throw new Error('scanned for nothing');
    }};
    const report = await clean([other, wanted], ['x:a']);

    assertEqual([report.removed.length, report.errors], [1, []]);
});

test('something only reported is never removed', async () => {
    const cleaner = fakeCleaner([{...finding('big'), kind: 'report'}], succeed);
    const report = await clean([cleaner], ['x:big']);

    assertEqual(cleaner.removals, []);
    assertEqual(report.skipped[0].reason, 'Mitoshi only reports this, it never removes it');
});

test('space freed by a removal that failed part of the way is counted', async () => {
    const cleaner = fakeCleaner([finding('a'), finding('b')], item => item.id === 'x:a'
        ? {removed: false, reason: '1 could not be deleted', freedBytes: 3}
        : succeed());
    const report = await clean([cleaner], ['x:a', 'x:b']);

    assertEqual(report.skipped, [{id: 'x:a', label: 'A', reason: '1 could not be deleted', freedBytes: 3}]);
    assertEqual(report.freedBytes, 8);
});

test('clean tells what it does, item by item', async () => {
    const cleaner = fakeCleaner([finding('a'), finding('busy', ['in use']), finding('b')],
        item => item.id === 'x:b' ? {removed: false, reason: 'changed since it was checked'} : succeed());
    const events = [];

    const report = await clean([cleaner], ['x:a', 'x:busy', 'x:b', 'x:gone'], event => events.push(event));

    assertEqual(events, [
        {event: 'checking'},
        {event: 'removing', id: 'x:a', label: 'A', index: 0, total: 4},
        {event: 'removed', id: 'x:a', label: 'A', freedBytes: 5},
        {event: 'skipped', id: 'x:busy', label: 'BUSY', reason: 'in use'},
        {event: 'removing', id: 'x:b', label: 'B', index: 2, total: 4},
        {event: 'skipped', id: 'x:b', label: 'B', reason: 'changed since it was checked'},
        {event: 'skipped', id: 'x:gone', reason: 'not found: it changed or was removed since the scan'},
    ]);
    assertEqual([report.removed.length, report.skipped.length], [1, 3]);
});

function batchCleaner(findings, removeTogether) {
    const batches = [];
    return {
        name: 'batch',
        prefix: 'y',
        batches,
        scan: () => ({findings, errors: []}),
        removeTogether(items) {
            batches.push(items.map(item => item.id));
            return removeTogether(items);
        },
    };
}

test('a cleaner that removes items together gets every ready one at once', async () => {
    const items = [{...finding('a'), id: 'y:a'}, {...finding('b', ['in use']), id: 'y:b'}, {...finding('c'), id: 'y:c'},
        {...finding('d'), id: 'y:d', kind: 'report'}];
    const cleaner = batchCleaner(items, ready => new Map(ready.map(item =>
        [item.id, item.id === 'y:a' ? {removed: true, freedBytes: 3} : {removed: false, reason: 'busy', freedBytes: 1}])));
    const other = fakeCleaner([finding('z')], succeed);

    const report = await clean([other, cleaner], ['y:c', 'x:z', 'y:b', 'y:a', 'y:d']);

    assertEqual(cleaner.batches, [['y:c', 'y:a']]);
    assertEqual(report.removed.map(item => item.id), ['x:z', 'y:a']);
    assertEqual(report.skipped.map(item => [item.id, item.reason]),
        [['y:c', 'busy'], ['y:b', 'in use'], ['y:d', 'Mitoshi only reports this, it never removes it']]);
    assertEqual(report.freedBytes, 9);
});

test('when removing together fails, every item says why and it is tried once', async () => {
    const cleaner = batchCleaner([{...finding('a'), id: 'y:a'}, {...finding('b'), id: 'y:b'}], () => {
        throw new Error('pkexec is missing');
    });
    const events = [];

    const report = await clean([cleaner], ['y:a', 'y:b'], event => events.push(event.event));

    assertEqual(cleaner.batches.length, 1);
    assertEqual(report.skipped.map(item => item.reason), ['pkexec is missing', 'pkexec is missing']);
    assertEqual(events, ['checking', 'removing', 'skipped', 'removing', 'skipped']);
});

test('an item a cleaner forgot to answer for is skipped, not taken as removed', async () => {
    const cleaner = batchCleaner([{...finding('a'), id: 'y:a'}], () => new Map());

    const report = await clean([cleaner], ['y:a']);

    assertEqual(report.skipped.map(item => item.reason), ['the cleaner did not say what it did']);
});

test('ambiguous IDs abort cleanup before any removal', async () => {
    const first = fakeCleaner([finding('a'), finding('b')], succeed);
    const second = fakeCleaner([finding('b')], succeed);
    await assertFails(() => clean([first, second], ['x:a', 'x:b']), /Duplicate finding id: x:b/);
    assertEqual([first.removals, second.removals], [[], []]);
});
