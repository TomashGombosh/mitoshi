import {homedir, userInfo} from 'node:os';

import {explain, ExplanationError, preview} from '../../../extension/panel/explanations.js';

const ANSWER_LIMIT = 128 * 1024;
const ANSWER_SECONDS = 30;

const PROBLEMS = {
    400: 'The provider rejected the request. Check that the model supports chat in Preferences.',
    401: 'The provider rejected the API key. Check the saved key in Preferences.',
    404: 'The provider rejected the request. Check that the model supports chat in Preferences.',
    429: 'The provider is rate limiting requests. Try again later.',
};

/** Reads a provider's answer, and no more of it than an explanation can need. */
export async function readAnswer(response) {
    if (response.status !== 200) {
        throw new ExplanationError(PROBLEMS[response.status] ??
            'The provider could not complete the request. Try again later.');
    }
    const parts = [];
    let length = 0;
    for await (const part of response.body) {
        length += part.length;
        if (length > ANSWER_LIMIT)
            throw new Error('Explanation response too large.');
        parts.push(part);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

const poster = fetch => async (url, headers, body, {signal}) => readAnswer(await fetch(url, {
    method: 'POST',
    headers: {...headers, 'content-type': 'application/json'},
    body,
    // The key goes to the provider and nowhere else.
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(ANSWER_SECONDS * 1000)]),
}));

/**
 * What Explain shows under each item: the request before it is sent, then the answer.
 * It has no access to what is ticked or to the engine. Nothing is sent without `send`.
 */
export class Explanations {
    /**
     * @param {object} options
     * @param {{explanations: object|null}} options.settings
     * @param {(provider: string) => Promise<string|null>} options.lookupKey
     * @param {typeof fetch} options.fetch
     * @param {() => void} options.changed
     * @param {{home: string, username: string}} [options.identity] left out of what is sent
     */
    constructor({settings, lookupKey, fetch, changed, identity = {home: homedir(), username: userInfo().username}}) {
        this._settings = settings;
        this._lookupKey = lookupKey;
        this._post = poster(fetch);
        this._changed = changed;
        this._identity = identity;
        this._boxes = new Map();
    }

    /** What to show under an item: `{state, message, request}`, or null. */
    of(id) {
        return this._boxes.get(id) ?? null;
    }

    _show(id, box) {
        this._boxes.set(id, box);
        this._changed();
    }

    /** Opens the box under an item with what would be sent, or closes it. */
    toggle(finding, check) {
        if (this._boxes.has(finding.id)) {
            this.close(finding.id);
            return;
        }
        try {
            const request = preview(this._settings.explanations, finding, check, this._identity);
            this._show(finding.id, request ? {state: 'preview', request}
                : {state: 'problem', message: 'AI explanations are off. Set up a provider in Preferences to use them.'});
        } catch {
            this._show(finding.id, {state: 'problem', message: 'Check your Explain settings in Preferences.'});
        }
    }

    /** Sends exactly the request that is shown. */
    async send(id) {
        const {state, request} = this.of(id) ?? {};
        if (state !== 'preview')
            return;
        const operation = new AbortController();
        const box = {state: 'asking', stop: () => operation.abort()};
        this._show(id, box);
        let next;
        try {
            const answer = await explain(request, {
                load: () => this._settings.explanations,
                lookup: this._lookupKey,
                post: this._post,
            }, {signal: operation.signal, is_cancelled: () => operation.signal.aborted});
            next = {state: 'answer', message: `AI explanation · ${request.provider}\n${answer}`};
        } catch (error) {
            next = {
                state: 'problem',
                message: error instanceof ExplanationError ? error.message
                    : 'No explanation available. Check your connection, provider, model and saved key.',
            };
        }
        // Closed since, or closed and opened again.
        if (this.of(id) === box)
            this._show(id, next);
    }

    close(id) {
        this.of(id)?.stop?.();
        this._boxes.delete(id);
        this._changed();
    }

    /** Discards what is shown and what is being asked for. */
    clear() {
        for (const id of [...this._boxes.keys()])
            this.close(id);
    }
}
