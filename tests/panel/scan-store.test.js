import Gio from 'gi://Gio';

import {Advice} from '../../extension/panel/advice.js';
import {ScanStore} from '../../extension/panel/scan-store.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

function scanFinding(id) {
    const advice = new Advice();
    advice.start();
    advice.add({check: 'caches', errors: [],
        findings: [{id, label: id, kind: 'rebuildable', sizeBytes: 3, effect: 'x', blockers: [], details: {}}]});
    advice.finish(1000);
    return advice.snapshot();
}

const modeOf = path => Gio.File.new_for_path(path)
    .query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null).get_attribute_uint32('unix::mode') & 0o777;

test('without a saved scan there is nothing to load', () => withFolder(async root => {
    assertEqual(await new ScanStore(`${root}/mitoshi-cleaner/last-scan.json`).load(), null);
}));

test('a saved scan is read back, and only its owner can read it', () => withFolder(async root => {
    const path = `${root}/mitoshi-cleaner/last-scan.json`;
    const store = new ScanStore(path);
    await store.save(scanFinding('cache:a'));

    const loaded = await new ScanStore(path).load();
    assertEqual([loaded.finishedAt, loaded.lines[0].findings[0].id], [1000, 'cache:a']);
    assertEqual([modeOf(path), modeOf(`${root}/mitoshi-cleaner`)], [0o600, 0o700]);
}));

test('writes happen in the order asked for', () => withFolder(async root => {
    const store = new ScanStore(`${root}/last-scan.json`);
    store.save(scanFinding('cache:first'));
    store.clear();
    await store.save(scanFinding('cache:last'));

    assertEqual((await store.load()).lines[0].findings[0].id, 'cache:last');
    await store.clear();
    await store.clear();
    assertEqual(await store.load(), null);
}));

test('a damaged file is ignored', () => withFolder(async root => {
    write(`${root}/last-scan.json`, '{"version": 1, "lines": [');
    assertEqual(await new ScanStore(`${root}/last-scan.json`).load(), null);
}));

test('once destroyed, a load gives nothing, and what is being saved still is', () => withFolder(async root => {
    const path = `${root}/last-scan.json`;
    await new ScanStore(path).save(scanFinding('cache:old'));

    const store = new ScanStore(path);
    const loading = store.load();
    const saving = store.save(scanFinding('cache:new'));
    store.destroy();
    assertEqual(await loading, null);
    await saving;

    assertEqual((await new ScanStore(path).load()).lines[0].findings[0].id, 'cache:new');
}));
