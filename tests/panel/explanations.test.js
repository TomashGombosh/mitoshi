import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {loadExplanations, saveExplanations} from '../../extension/engine/adapters/config.js';
import {explain, preview} from '../../extension/panel/explanations.js';
import {readResponse} from '../../extension/panel/provider.js';
import {withFolder, write} from '../fixture.js';
import {assertEqual, assertFails, test} from '../harness.js';

const identity = {home: '/home/a.b', username: 'a.b'};
const finding = Object.freeze({
    id: 'worktree:private', label: '/home/a.b/projects/A.B-repo', sizeBytes: 1024, kind: 'permanent',
    details: {path: '/private', ignored: ['secret.env'], command: 'private command'},
    blockers: ['private reason'], effect: 'private description',
});
const settings = {provider: 'OpenAI', model: 'test-model'};
const review = options => preview(options, finding, 'worktrees', identity);

test('Explain starts off and only saves provider and model alongside existing settings', () =>
    withFolder(root => {
        const file = `${root}/config.json`;
        write(file, '{"backgroundScans":false}');
        assertEqual(review(loadExplanations(file)), null);
        saveExplanations({...settings, key: 'never store this'}, file);
        const config = () => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(file)[1]));
        assertEqual(config(), {backgroundScans: false, explanations: settings});
        saveExplanations(null, file);
        assertEqual(config(), {backgroundScans: false});
    }));

test('the preview includes only the sanitized name, category, size and risk', () => {
    const {body} = review(settings);
    const {messages} = JSON.parse(body);
    assertEqual(JSON.parse(messages[0].content.split('\n').at(-1)), {
        category: 'Git worktrees', name: '[user]-repo', bytes: 1024, risk: 'permanent',
    });
    assertEqual(/private|secret|home|projects|a\.b/i.test(body), false);
});

const destinations = {
    Anthropic: 'https://api.anthropic.com/v1/messages',
    OpenAI: 'https://api.openai.com/v1/chat/completions',
    Gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    OpenRouter: 'https://openrouter.ai/api/v1/chat/completions',
};

for (const [provider, url] of Object.entries(destinations)) {
    test(`${provider} receives the exact preview and returns plain text`, async () => {
        const options = {...settings, provider};
        const request = review(options);
        const calls = [];
        const reply = await explain(request, {
            load: () => options,
            lookup: name => name === provider ? 'fake-key' : null,
            post(endpoint, headers, body) {
                calls.push({endpoint, headers, body});
                return provider === 'Anthropic' ? {content: [{type: 'text', text: 'Explanation'}]} :
                    {choices: [{message: {content: 'Explanation'}}]};
            },
        }, new Gio.Cancellable());
        const headers = provider === 'Anthropic' ? {'x-api-key': 'fake-key', 'anthropic-version': '2023-06-01'} :
            {Authorization: 'Bearer fake-key'};
        assertEqual(calls, [{endpoint: url, headers, body: request.body}]);
        assertEqual(request.body.includes('fake-key'), false);
        assertEqual(reply, 'Explanation');
    });
}

test('invalid providers, missing keys, cancellation and changed settings prevent transmission', async () => {
    await assertFails(() => review({...settings, provider: 'https://example.invalid'}), /provider/);
    const request = review(settings);
    let calls = 0;
    for (const mode of ['disabled', 'changed', 'cancelled', 'missing']) {
        const cancel = new Gio.Cancellable();
        let current = mode === 'disabled' ? null : settings;
        await assertFails(() => explain(request, {
            load: () => current,
            lookup() {
                if (mode === 'changed')
                    current = {...settings, provider: 'Gemini'};
                if (mode === 'cancelled')
                    cancel.cancel();
                return mode === 'missing' ? null : 'fake-key';
            },
            post: () => calls++,
        }, cancel), /settings|key/);
    }
    assertEqual(calls, 0);
});

test('a tool call without explanation text is rejected', async () => {
    await assertFails(() => explain(review(settings), {
        load: () => settings,
        lookup: () => 'fake-key',
        post: () => ({choices: [{message: {tool_calls: [{name: 'clean'}]}}]}),
    }, new Gio.Cancellable()), /No explanation/);
});

test('an OpenRouter key saved under another provider is never transmitted', async () => {
    let sent = false;
    await assertFails(() => explain(review(settings), {
        load: () => settings,
        lookup: () => 'sk-or-v1-test-key',
        post: () => { sent = true; },
    }, new Gio.Cancellable()), /Select OpenRouter/);
    assertEqual(sent, false);
});

test('an empty OpenRouter response at the token limit suggests a chat model', async () => {
    const options = {provider: 'OpenRouter', model: 'nvidia/nemotron-3.5-lightning:free'};
    await assertFails(() => explain(review(options), {
        load: () => options,
        lookup: () => 'sk-or-v1-test-key',
        post: () => ({choices: [{finish_reason: 'length', message: {content: null}}]}),
    }, new Gio.Cancellable()), /output limit.*openrouter\/free/);
});

test('provider responses are bounded and decode Unicode across chunks', async () => {
    const stream = value => Gio.MemoryInputStream.new_from_bytes(
        new GLib.Bytes(new TextEncoder().encode(JSON.stringify(value))));
    const message = 'x'.repeat(8190) + '🐺';
    assertEqual(await readResponse(stream(message), null), message);
    await assertFails(() => readResponse(stream('x'.repeat(131072)), null), /too large/);
});

test('rate-limit responses are handled without reading the provider body', async () => {
    await assertFails(() => readResponse(null, null, 429), /rate limiting/);
});
