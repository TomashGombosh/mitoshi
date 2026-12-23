import {Advice, asksPassword, checkedText, Cleaning, outermost, overviewCopy, readSnapshot, riskOf, selectable, sentence,
    setupOf, toneOf}
    from '../../extension/panel/advice.js';
import {assertEqual, assertFails, test} from '../harness.js';

const item = (id, kind, sizeBytes, blockers = []) => ({id, label: id, kind, sizeBytes, effect: 'x', blockers});
const size = bytes => `${bytes} B`;
const calm = {pose: 'watch', reasons: []};

function scanned(...lines) {
    const advice = new Advice();
    advice.preselect = true;
    advice.start();
    lines.forEach(line => advice.add({errors: [], ...line}));
    advice.finish(1000);
    return advice;
}

test('checks are listed in a fixed order, the largest item first, whatever order they finish in', () => {
    const advice = scanned(
        {check: 'Trash', findings: [item('trash:1', 'permanent', 5)]},
        {check: 'caches', findings: [item('cache:small', 'rebuildable', 1), item('cache:big', 'rebuildable', 9)]},
        {check: 'worktrees', findings: []});

    assertEqual(advice.sections.map(({title, findings}) => [title, findings.map(finding => finding.id)]),
        [['Caches', ['cache:big', 'cache:small']], ['Trash', ['trash:1']]]);
});

test('within a check, items that can be ticked come first', () => {
    const advice = scanned({check: 'worktrees', findings: [
        item('worktree:old', 'permanent', 90, ['not merged']), item('worktree:done', 'permanent', 10),
        item('worktree:busy', 'permanent', 50, ['in use']), item('worktree:big', 'permanent', 20)]});

    assertEqual(advice.findings.map(finding => finding.id),
        ['worktree:big', 'worktree:done', 'worktree:old', 'worktree:busy']);
});

test('only items that can be made again are ticked for the user', () => {
    const advice = scanned({check: 'caches', findings: [
        item('cache:free', 'rebuildable', 4),
        item('cache:busy', 'rebuildable', 3, ['in use']),
        item('worktree:done', 'permanent', 2),
        item('folder:videos', 'report', 9),
    ]});

    assertEqual(advice.selection.map(finding => finding.id), ['cache:free']);
    assertEqual([advice.selectedBytes, advice.cleanableBytes], [4, 6]);
});

test('with ticking turned off, only what the user ticks is ticked, and it stays so across scans', () => {
    const items = [item('cache:a', 'rebuildable', 4), item('cache:b', 'rebuildable', 3), item('worktree:c', 'permanent', 2),
        item('cache:busy', 'rebuildable', 1, ['in use']), item('folder:videos', 'report', 9)];
    const advice = scanned({check: 'caches', findings: items});
    advice.preselect = false;
    assertEqual([advice.selection, advice.selectedBytes, advice.cleanableBytes], [[], 0, 9]);

    advice.findings.forEach(finding => advice.choose(finding, finding.id !== 'cache:b'));
    advice.start();
    advice.add({check: 'caches', findings: [...items, item('cache:new', 'rebuildable', 5)], errors: []});
    advice.finish(2000);
    assertEqual(advice.selection.map(finding => finding.id), ['cache:a', 'worktree:c']);

    // What the user chose also outlasts turning it on again and forgetting the findings.
    advice.preselect = true;
    assertEqual(advice.selection.map(finding => finding.id), ['cache:new', 'cache:a', 'worktree:c']);
    advice.reset();
    assertEqual(advice.preselect, true);
});

test('nothing starts ticked before the settings are read', () => {
    const advice = new Advice();
    advice.add({check: 'caches', findings: [item('cache:a', 'rebuildable', 1)], errors: []});
    assertEqual(advice.selection, []);
});

test('locked items and reports can never be ticked', () => {
    const advice = scanned({check: 'caches', findings: [
        item('cache:busy', 'rebuildable', 3, ['in use']), item('folder:videos', 'report', 9)]});

    advice.findings.forEach(finding => advice.choose(finding, true));

    assertEqual(advice.selection, []);
    assertEqual(advice.findings.map(selectable), [false, false]);
});

test('ticks are kept across scans for the same items', () => {
    const advice = scanned({check: 'caches', findings: [item('cache:a', 'rebuildable', 1), item('worktree:b', 'permanent', 2)]});
    const byId = id => advice.findings.find(finding => finding.id === id);
    advice.choose(byId('cache:a'), false);
    advice.choose(byId('worktree:b'), true);

    advice.start();
    advice.add({check: 'caches', findings: [item('cache:a', 'rebuildable', 1), item('worktree:b', 'permanent', 2),
        item('cache:new', 'rebuildable', 1)], errors: []});

    assertEqual(advice.selection.map(finding => finding.id).sort(), ['cache:new', 'worktree:b']);
});

test('missing project folders get their own line, other problems are listed', () => {
    const advice = scanned({check: 'worktrees', findings: [], errors: [
        {cleaner: 'worktrees', message: 'No project folders are chosen yet'},
        {cleaner: 'worktrees', message: 'one repository failed'}]});

    assertEqual([advice.needsFolders, advice.problems.map(error => error.message), advice.empty],
        [true, ['one repository failed'], false]);
});

test('nothing found is empty only when every check could look', () => {
    assertEqual(scanned({check: 'caches', findings: []}).empty, true);
    assertEqual(scanned({check: 'caches', findings: [], errors: [{cleaner: 'caches', message: 'unreadable'}]}).empty, false);
    const failed = new Advice();
    failed.start();
    failed.finish(1000, 'gjs is missing');
    assertEqual(failed.empty, false);
});

test('the overview says how fresh the advice is', () => {
    const advice = new Advice();
    assertEqual(checkedText(advice, 0), 'Not checked yet');
    advice.start();
    advice.add({check: 'caches', findings: [], errors: []});
    assertEqual(checkedText(advice, 0), 'Checking… 1 of 9');
    advice.finish(1000);
    assertEqual([checkedText(advice, 1059), checkedText(advice, 1060), checkedText(advice, 1300)],
        ['Checked just now', 'Checked a minute ago', 'Checked 5 minutes ago']);
    const hour = 60 * 60;
    assertEqual([checkedText(advice, 1000 + hour), checkedText(advice, 1000 + 6 * hour - 1),
        checkedText(advice, 1000 + 24 * hour), checkedText(advice, 1000 + 72 * hour)],
    ['Checked an hour ago', 'Checked 5 hours ago', 'Checked a day ago', 'Checked 3 days ago']);
    // The clock was turned back.
    assertEqual(checkedText(advice, 900), 'Checked just now');
});

test('a new scan shows the last one until each check reports again', () => {
    const advice = scanned(
        {check: 'caches', findings: [item('cache:a', 'rebuildable', 4)]},
        {check: 'Trash', findings: [item('trash:1', 'permanent', 2)]});
    const ids = () => advice.findings.map(finding => finding.id);

    advice.start();
    assertEqual([ids(), advice.cleanableBytes, checkedText(advice, 1000)], [['cache:a', 'trash:1'], 6, 'Checking… 0 of 9']);
    advice.add({check: 'caches', findings: [item('cache:b', 'rebuildable', 1)], errors: []});
    assertEqual(ids(), ['cache:b', 'trash:1']);

    // A check that did not report again has nothing to show.
    advice.finish(2000);
    assertEqual([ids(), advice.finishedAt], [['cache:b'], 2000]);
});

test('a scan that fails keeps what the last one found', () => {
    const advice = scanned({check: 'caches', findings: [item('cache:a', 'rebuildable', 4)],
        errors: [{cleaner: 'caches', message: 'old problem'}]});
    advice.start();
    advice.finish(2000, 'the engine stopped');

    assertEqual([advice.findings.map(finding => finding.id), advice.failure, advice.errors.length],
        [['cache:a'], 'the engine stopped', 1]);
});

test('a check that reports again replaces its problems', () => {
    const advice = scanned({check: 'worktrees', findings: [], errors: [{cleaner: 'worktrees', message: 'locked'}]});
    advice.start();
    advice.add({check: 'worktrees', findings: [], errors: []});
    advice.finish(2000);

    assertEqual([advice.errors, advice.empty], [[], true]);
});

test('a saved scan comes back as it was', () => {
    const at = (id, kind, sizeBytes, blockers = []) => ({...item(id, kind, sizeBytes, blockers), details: {path: `/p/${id}`}});
    const advice = scanned(
        {check: 'worktrees', findings: [at('worktree:a', 'permanent', 5, ['in use'])],
            errors: [{cleaner: 'worktrees', message: 'one repository failed'}]},
        {check: 'caches', findings: [at('cache:a', 'rebuildable', 3)]});

    const copy = new Advice();
    copy.restore(readSnapshot(JSON.parse(JSON.stringify(advice.snapshot()))));

    assertEqual(copy.sections, advice.sections);
    assertEqual([copy.errors, copy.finishedAt, copy.failure, copy.scanning, copy.cleanableBytes],
        [advice.errors, 1000, null, false, 3]);
});

test('a saved scan that cannot be trusted is refused', async () => {
    const good = scanned({check: 'caches', findings: [{...item('cache:a', 'rebuildable', 3), details: {}}]}).snapshot();
    const changed = edit => {
        const copy = JSON.parse(JSON.stringify(good));
        edit(copy);
        return () => readSnapshot(copy);
    };

    await assertFails(changed(copy => (copy.version = 0)), /another version/);
    await assertFails(changed(copy => (copy.finishedAt = 'yesterday')), /incomplete/);
    await assertFails(changed(copy => (copy.lines[0].check = 'everything')), /cannot be read/);
    await assertFails(changed(copy => (copy.lines[0].errors = [{message: 'no cleaner'}])), /cannot be read/);
    await assertFails(changed(copy => delete copy.lines[0].findings[0].effect), /what removing it means/);
    await assertFails(changed(copy => (copy.lines[0].findings[0].blockers = 'in use')), /locked/);
    await assertFails(changed(copy => (copy.lines[0].findings[0].sizeBytes = -1)), /invalid size/);
    await assertFails(changed(copy => (copy.lines[0].findings[0].details = null)), /details/);
    await assertFails(() => readSnapshot(null), /another version/);
});

test('the overview names what is high and how much can be cleaned', () => {
    const advice = scanned({check: 'caches', findings: [item('cache:a', 'rebuildable', 300)]});
    const copy = mood => overviewCopy({mood, advice, diskFree: '36 GB', size});

    assertEqual(copy({pose: 'guard', reasons: ['disk', 'memory']}),
        {title: 'Disk space is running low', sentence: 'You have 36 GB left. Review 300 B of cleanup options.'});
    assertEqual(copy({pose: 'howl', reasons: ['memory']}),
        {title: 'Memory almost full', sentence: 'Review 300 B of cleanup options.'});
    assertEqual(copy({pose: 'rest', reasons: []}).title, 'All quiet');
    assertEqual(overviewCopy({mood: calm, advice: scanned(), diskFree: null, size}).sentence,
        'Nothing needs cleaning right now.');
    const checking = new Advice();
    checking.start();
    assertEqual(overviewCopy({mood: calm, advice: checking, diskFree: null, size}).sentence,
        'Looking for files you can clean…');
    checking.finish(5, 'stopped');
    assertEqual(overviewCopy({mood: calm, advice: checking, diskFree: null, size}).sentence,
        'Mitoshi couldn’t look for files to clean.');
});

test('cleaning shows the item being removed and how far it has got', () => {
    const cleaning = new Cleaning([item('a', 'rebuildable', 1), item('b', 'permanent', 2)]);
    const steps = [];
    for (const line of [{event: 'checking'}, {event: 'removing', label: 'A'}, {event: 'removed', label: 'A'},
        {event: 'removing', label: 'B'}, {event: 'skipped', label: 'B'}]) {
        assertEqual(cleaning.add(line), false);
        steps.push([cleaning.status, cleaning.fraction]);
    }

    assertEqual(steps, [
        ['Checking each item again before removing it', 0],
        ['Removing A · 1 of 2', 0], ['Removing A · 2 of 2', 0.5], ['Removing B · 2 of 2', 0.5], ['Removing B · 2 of 2', 1],
    ]);
    assertEqual(cleaning.add({event: 'done', freedBytes: 1, removed: [], skipped: []}), true);
});

test('caches are safe, other rebuildable items need rebuilding', () => {
    assertEqual([
        riskOf(item('cache:a', 'rebuildable', 1), 'caches'),
        riskOf(item('leftover:a', 'rebuildable', 1), 'leftovers'),
        riskOf(item('worktree:a', 'permanent', 1), 'worktrees'),
        riskOf(item('folder:a', 'report', 1), 'large folders'),
        riskOf({...item('system:a', 'rebuildable', 1), details: {cache: true}}, 'system files'),
        riskOf({...item('system:b', 'permanent', 1), details: {cache: true}}, 'system files'),
    ], ['safe', 'rebuild', 'permanent', 'manual', 'safe', 'permanent']);
});

test('system files say where to get the helper, and that they ask for a password', () => {
    const url = 'https://github.com/TomashGombosh/mitoshi/releases/latest';
    const locked = {...item('system:a', 'rebuildable', 1, ['the Mitoshi helper is not installed']),
        details: {needsPassword: true, setup: url}};
    const ready = {...item('system:b', 'permanent', 2), details: {needsPassword: true}};
    const cache = item('cache:a', 'rebuildable', 3);

    assertEqual([setupOf([cache, locked]), setupOf([cache, ready]), setupOf([])], [url, null, null]);
    assertEqual([asksPassword([cache, ready]), asksPassword([cache]), asksPassword([])], [true, false, false]);
    assertEqual([new Cleaning([cache, ready]).asksPassword, new Cleaning([cache]).asksPassword], [true, false]);
});

test('a meter is coloured only when the wolf names it', () => {
    assertEqual([
        toneOf({pose: 'guard', reasons: ['disk']}, 'disk'),
        toneOf({pose: 'howl', reasons: ['memory', 'disk']}, 'disk'),
        toneOf({pose: 'howl', reasons: ['memory']}, 'cpu'),
        toneOf({pose: 'rest', reasons: []}, 'memory'),
    ], ['warning', 'critical', 'normal', 'normal']);
});

test('an item inside another ticked one is counted once', () => {
    const at = (id, path, sizeBytes) => ({...item(id, 'rebuildable', sizeBytes), details: {path}});
    const advice = scanned(
        {check: 'worktrees', findings: [{...at('worktree:old', '/p/old', 5), kind: 'permanent'}]},
        {check: 'leftovers', findings: [at('leftover:build', '/p/old/build', 2), at('leftover:other', '/p/older/build', 3)]});

    assertEqual([advice.selectedBytes, advice.cleanableBytes], [5, 8]);
    advice.choose(advice.findings.find(finding => finding.id === 'worktree:old'), true);
    assertEqual([advice.selectedBytes, advice.cleanableBytes], [8, 8]);
    assertEqual(outermost([at('a', '/p', 1), at('b', '/p', 1)]).length, 2);
});

test('reasons read as sentences', () => {
    assertEqual([sentence('already removed'), sentence('In use.'), sentence(' gone '), sentence('')],
        ['Already removed.', 'In use.', 'Gone.', '']);
});
