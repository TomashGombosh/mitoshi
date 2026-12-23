// A minimal test runner: Ubuntu does not package a GJS test framework. Under
// Node.js its own runner is used.
import {onNode} from './platform.js';

export const tests = [];

const register = onNode ? (await import('node:test')).test : (name, run) => tests.push({name, run});

export function test(name, run) {
    register(name, () => run());
}

export function assertEqual(actual, expected) {
    const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
    if (a !== b)
        throw new Error(`expected ${b}, got ${a}`);
}

export async function assertFails(run, pattern) {
    try {
        await run();
    } catch (error) {
        if (!pattern.test(error.message))
            throw new Error(`expected an error matching ${pattern}, got: ${error.message}`, {cause: error});
        return;
    }
    throw new Error(`expected an error matching ${pattern}, but nothing was thrown`);
}
