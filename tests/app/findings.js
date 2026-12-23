// What the stand-in engine finds. Ids look like the engine's: a kind and a SHA-256.
const id = (kind, letter) => `${kind}:${letter.repeat(64)}`;

const finding = (kind, letter, fields) => ({id: id(kind, letter), blockers: [], details: {}, ...fields});

export const ATLAS = finding('leftover', 'a', {
    label: 'atlas/node_modules', kind: 'rebuildable', sizeBytes: 840_000_000,
    effect: 'Run npm ci in atlas to restore dependencies.',
});
export const API = finding('leftover', 'b', {
    label: 'api/node_modules', kind: 'rebuildable', sizeBytes: 460_000_000,
    effect: 'Dependencies would need reinstalling.', blockers: ['in use by Node.js'],
});
export const OLD_UI = finding('worktree', 'c', {
    label: 'Git worktree · old-ui', kind: 'permanent', sizeBytes: 620_000_000,
    effect: 'Removes the checkout. Its branch and stashes stay.',
    details: {ignored: ['.env', 'build/cache.db'], untouched: true},
});
export const NPM_CACHE = finding('cache', 'd', {
    label: 'npm cache', kind: 'rebuildable', sizeBytes: 320_000_000,
    effect: 'Downloads come back when they are needed.', details: {cache: true},
});
export const VIDEOS = finding('large', 'e', {
    label: 'Videos', kind: 'report', sizeBytes: 4_200_000_000,
    effect: 'Review large files yourself. Mitoshi never removes this folder.', details: {path: '/home/me/Videos'},
});

/** One line for each check, as `scan --each` prints them. */
export const SCAN = [
    {check: 'worktrees', findings: [OLD_UI], errors: []},
    {check: 'leftovers', findings: [ATLAS, API], errors: []},
    {check: 'caches', findings: [NPM_CACHE], errors: []},
    {check: 'large folders', findings: [VIDEOS], errors: []},
];

export const PROGRAMS = {
    cpu: [{name: 'Code', percent: 12.4}, {name: 'Firefox', percent: 7}],
    memory: [{name: 'Code', bytes: 2_100_000_000}],
};
