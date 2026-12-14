import {clean} from '../../extension/engine/app/clean.js';
import {assertEqual, test} from '../harness.js';

const finding = (id, blockers = []) => ({id, label: id.toUpperCase(), blockers});

function fakeCleaner(findings, remove) {
    const removals = [];
    return {
        name: 'fake',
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
    const report = await clean([cleaner], ['a', 'b', 'a']);

    assertEqual(cleaner.removals, ['a', 'b']);
    assertEqual(report.removed.map(item => item.label), ['A', 'B']);
    assertEqual(report.freedBytes, 10);
});

test('clean never asks to remove a blocked or unknown item', async () => {
    const cleaner = fakeCleaner([finding('busy', ['in use', 'not merged'])], succeed);
    const report = await clean([cleaner], ['busy', 'gone']);

    assertEqual(cleaner.removals, []);
    assertEqual(report.skipped, [
        {id: 'busy', label: 'BUSY', reason: 'in use, not merged'},
        {id: 'gone', reason: 'not found: it changed or was removed since the scan'},
    ]);
});

test('a refusal or failure is reported and the rest still run', async () => {
    const cleaner = fakeCleaner([finding('a'), finding('b'), finding('c')], item => {
        if (item.id === 'a')
            throw new Error('permission denied');
        return item.id === 'b' ? {removed: false, reason: 'in use'} : succeed();
    });
    const report = await clean([cleaner], ['a', 'b', 'c']);

    assertEqual(report.skipped.map(item => item.reason), ['permission denied', 'in use']);
    assertEqual(report.removed.map(item => item.id), ['c']);
    assertEqual(report.freedBytes, 5);
});
