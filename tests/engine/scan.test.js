import {scan} from '../../extension/engine/app/scan.js';
import {assertEqual, assertFails, test} from '../harness.js';

const cleaner = (name, ...ids) => ({name, scan: async () => ids.map(id => ({id}))});

test('scan collects findings from every cleaner', async () => {
    const report = await scan([cleaner('a', 'one'), cleaner('b', 'two')]);
    assertEqual(report, {findings: [{id: 'one'}, {id: 'two'}], errors: []});
});

test('scan reports a failed cleaner and keeps the others', async () => {
    const broken = {
        name: 'broken',
        scan: () => {
            throw new Error('podman not found');
        },
    };
    const report = await scan([broken, cleaner('b', 'two')]);
    assertEqual(report, {
        findings: [{id: 'two'}],
        errors: [{cleaner: 'broken', message: 'podman not found'}],
    });
});

test('scan rejects two findings with the same id', async () => {
    await assertFails(() => scan([cleaner('a', 'one'), cleaner('b', 'one')]), /Duplicate finding id/);
});
