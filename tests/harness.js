// A minimal test runner: Ubuntu does not package a GJS test framework.
export const tests = [];

export function test(name, run) {
    tests.push({name, run});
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
