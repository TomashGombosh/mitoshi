import {URL} from 'node:url';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {poses, startMotion} from '../extension/wolf/motion.js';

function simulate(mood, random = 0) {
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
    const stop = startMotion(mood, view, schedule, () => random);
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

test('sleeping breathes, twitches and never blinks', () => {
    const {advance, calls} = simulate('sleeping');
    advance(60000);
    assert.deepEqual(calls.slice(0, 4), [
        ['scale', 1.018], ['scale', 1], ['left', -9], ['left', 0],
    ]);
    assert.ok(!calls.some(([name]) => name === 'closed'));
});

test('alert opens eyes after 125 ms and can twitch either ear', () => {
    const {advance, calls} = simulate('alert');
    advance(1800);
    assert.deepEqual(calls.at(-1), ['closed', true]);
    advance(125);
    assert.deepEqual(calls.at(-1), ['closed', false]);
    const other = simulate('alert', 0.75);
    other.advance(11750);
    assert.deepEqual(other.calls.at(-1), ['right', 9]);
    other.advance(105);
    assert.deepEqual(other.calls.at(-1), ['right', 0]);
});

for (const at of [1800, 5000]) {
    test(`stop at ${at} ms cancels every timer and resets once`, () => {
        const {stop, calls, tasks, advance} = simulate('alert');
        advance(at);
        stop();
        stop();
        assert.equal(tasks.size, 0);
        advance(60000);
        assert.deepEqual(calls.at(-1), ['reset']);
        assert.equal(calls.filter(([name]) => name === 'reset').length, 1);
    });
}

for (const [mood, ears] of Object.entries(poses)) {
    test(`${mood} assembled artwork matches the aligned layers`, () => {
        function art(suffix) {
            const url = new URL(`../extension/wolf/mitoshi-${mood}${suffix}.svg`, import.meta.url);
            const svg = readFileSync(url, 'utf8');
            assert.match(svg, /viewBox="0 0 512 512"/);
            assert.doesNotMatch(svg, /<(image|filter|text|script)\b/);
            return svg.replace(/<\/?svg[^>]*>|\s+/g, '');
        }
        let layers = art('-base');
        for (const [side, [x, y]] of Object.entries(ears)) {
            const pivot = `<!--pivot${x}${y}-->`;
            const ear = art('-ear-' + side);
            assert.ok(ear.includes(pivot));
            layers += ear.replace(pivot, '');
        }
        if (mood === 'alert') {
            layers += art('-eyes-open');
            assert.notEqual(art('-eyes-open'), art('-eyes-closed'));
        }
        assert.equal(art(''), layers);
    });
}
