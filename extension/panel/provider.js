import GLib from 'gi://GLib';

import {readSettings} from '../engine/adapters/settings-file.js';
import {lookupKey} from '../engine/adapters/keyring.js';
import {explain, preview} from './explanations.js';

function readChunk(stream, cancellable) {
    return new Promise((resolve, reject) => {
        stream.read_bytes_async(8192, GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
            try {
                resolve(source.read_bytes_finish(result));
            } catch (error) {
                reject(error);
            }
        });
    });
}

// Limit the decoded response even when a provider omits Content-Length.
export async function readResponse(stream, cancellable) {
    const buffer = new Uint8Array(128 * 1024);
    let offset = 0;
    for (;;) {
        const chunk = await readChunk(stream, cancellable);
        if (!chunk.get_size())
            return JSON.parse(new TextDecoder().decode(buffer.subarray(0, offset)));
        if (offset + chunk.get_size() > buffer.length)
            throw new Error('Explanation response too large.');
        buffer.set(chunk.get_data(), offset);
        offset += chunk.get_size();
    }
}

async function post(url, headers, body, cancellable) {
    const {default: Soup} = await import('gi://Soup?version=3.0');
    if (cancellable.is_cancelled())
        throw new Error('Cancelled');
    const session = new Soup.Session({timeout: 30});
    const message = Soup.Message.new('POST', url);
    message.add_flags(Soup.MessageFlags.NO_REDIRECT);
    for (const [name, value] of Object.entries(headers))
        message.get_request_headers().replace(name, value);
    message.set_request_body_from_bytes('application/json', new GLib.Bytes(new TextEncoder().encode(body)));
    const stream = await new Promise((resolve, reject) => {
        session.send_async(message, GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
            try {
                resolve(source.send_finish(result));
            } catch (error) {
                reject(error);
            }
        });
    });
    try {
        if (message.get_status() !== 200)
            throw new Error('Provider request failed.');
        return await readResponse(stream, cancellable);
    } finally {
        stream.close_async(GLib.PRIORITY_DEFAULT, null, (source, result) => {
            try {
                source.close_finish(result);
            } catch {
                // A cancelled request can already have closed its stream.
            }
        });
    }
}

async function loadExplanations(cancellable) {
    return (await readSettings(cancellable)).explanations ?? null;
}

export async function previewItem(finding, check, cancellable) {
    return preview(await loadExplanations(cancellable), finding, check,
        {home: GLib.get_home_dir(), username: GLib.get_user_name()});
}

export function sendExplanation(request, cancellable) {
    return explain(request, {load: loadExplanations, lookup: lookupKey, post}, cancellable);
}
