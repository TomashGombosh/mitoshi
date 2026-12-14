import {createFinding, Kind, mayBePreselected} from '../../extension/engine/domain/finding.js';
import {assertEqual, assertFails, test} from '../harness.js';

const valid = {id: 'trash', label: 'Trash', kind: Kind.PERMANENT, sizeBytes: 10};

test('a finding keeps its fields', () => {
    assertEqual(createFinding(valid), valid);
});

test('a finding rejects missing or invalid fields', async () => {
    await assertFails(() => createFinding({...valid, id: ''}), /needs an id/);
    await assertFails(() => createFinding({...valid, label: ''}), /needs a label/);
    await assertFails(() => createFinding({...valid, kind: 'other'}), /unknown kind/);
    await assertFails(() => createFinding({...valid, sizeBytes: -1}), /invalid size/);
    await assertFails(() => createFinding({...valid, sizeBytes: 1.5}), /invalid size/);
});

test('only rebuildable findings may be preselected', () => {
    assertEqual(mayBePreselected(createFinding(valid)), false);
    assertEqual(mayBePreselected(createFinding({...valid, kind: Kind.REBUILDABLE})), true);
});
