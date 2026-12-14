import {URL} from 'node:url';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {fronts, ground, poses, startMotion, stills} from '../extension/wolf/motion.js';

function simulate(random = 0) {
    let now = 0;
    const calls = [];
    const tasks = new Set();
    function schedule(delay, fn) {
        const job = {at: now + delay, fn};
        tasks.add(job);
        return () => tasks.delete(job);
    }
    const view = {
        breathe: scale => calls.push(['scale', scale]),
        turn: (side, angle) => calls.push([side, angle]),
        closeEyes: closed => calls.push(['closed', closed]),
        reset: () => calls.push(['reset']),
    };
    const stop = startMotion(view, schedule, () => random);
    function advance(ms) {
        const until = now + ms;
        while (tasks.size) {
            const next = [...tasks].sort((a, b) => a.at - b.at)[0];
            if (next.at > until)
                break;
            now = next.at;
            tasks.delete(next);
            next.fn();
        }
        now = until;
    }
    return {advance, stop, calls, tasks};
}

test('the wolf breathes over half a 5.2 s cycle', () => {
    const {advance, calls} = simulate();
    advance(2600);
    assert.deepEqual(calls.filter(([name]) => name === 'scale'), [['scale', 1.018], ['scale', 1]]);
});

test('eyes open again after 125 ms and either ear turns by 6 degrees', () => {
    const {advance, calls} = simulate();
    advance(1800);
    assert.deepEqual(calls.at(-1), ['closed', true]);
    advance(125);
    assert.deepEqual(calls.at(-1), ['closed', false]);
    const left = simulate();
    left.advance(5000);
    assert.deepEqual(left.calls.at(-1), ['left', -6]);
    const right = simulate(0.75);
    right.advance(11750);
    assert.deepEqual(right.calls.at(-1), ['right', 6]);
    right.advance(105);
    assert.deepEqual(right.calls.at(-1), ['right', 0]);
});

for (const at of [1800, 5000]) {
    test(`stop at ${at} ms cancels every timer and resets once`, () => {
        const {stop, calls, tasks, advance} = simulate();
        advance(at);
        stop();
        stop();
        assert.equal(tasks.size, 0);
        advance(60000);
        assert.deepEqual(calls.at(-1), ['reset']);
        assert.equal(calls.filter(([name]) => name === 'reset').length, 1);
    });
}

function png(name) {
    const file = readFileSync(new URL(`../extension/wolf/${name}.png`, import.meta.url));
    assert.equal(file.subarray(1, 4).toString(), 'PNG', name);
    assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [512, 512], name);
    // The extension ships the painted masters unchanged.
    assert.ok(file.equals(readFileSync(new URL(`../assets/desktop/${name}.png`, import.meta.url))), name);
}

test('the pivots and ground line are those of the painted masters', () => {
    const masters = JSON.parse(readFileSync(new URL('../assets/desktop/pivots.json', import.meta.url), 'utf8'));
    assert.deepEqual(poses, masters.ears);
    assert.equal(ground, masters.ground / masters.canvas[1]);
});

test('every pose has its pictures', () => {
    for (const pose of Object.keys(poses)) {
        for (const part of ['base', 'ear-left', 'ear-right', 'eyes-open', 'eyes-closed'])
            png(`mitoshi-${pose}-${part}`);
    }
    fronts.forEach(pose => png(`mitoshi-${pose}-front`));
    stills.forEach(pose => png(`mitoshi-${pose}`));
    assert.deepEqual([...Object.keys(poses), ...stills].sort(), ['guard', 'howl', 'patrol', 'play', 'rest', 'watch']);
});
