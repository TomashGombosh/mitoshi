import {cacheCleaner} from '../../extension/engine/cleaners/caches.js';
import {assertEqual, test} from '../harness.js';

test('a cache that becomes busy after scanning is never removed', () => {
    const removed = [];
    const used = [];
    const cleaner = cacheCleaner({
        home: '/home/test',
        folders: {
            isPlainFolder: (_home, path) => path === '.gradle/caches',
            removeFolder: path => removed.push(path),
        },
        findingId: prefix => `${prefix}:gradle`,
        sizeBytes: () => 4096,
        loadConfig: () => ({ignore: []}),
        usedPaths: () => used,
        processCommands: () => [],
    });

    const {findings: [cache], errors} = cleaner.scan();
    assertEqual(errors, []);
    assertEqual([cache.id, cache.sizeBytes, cache.blockers], ['cache:gradle', 4096, []]);

    used.push('/home/test/.gradle/daemon');
    assertEqual(cleaner.remove(cache), {removed: false, reason: 'in use'});
    assertEqual(removed, []);
});
