import process from 'node:process';

import {AsyncEntry} from '@napi-rs/keyring';

const entry = provider => new AsyncEntry('io.github.tomashgombosh.Mitoshi.Explain', provider);

/** API keys, in the system's own store and never in a file of Mitoshi's. */
export const keys = {
    place: process.platform === 'win32' ? 'Credential Manager' : 'the Keychain',
    lookup: provider => entry(provider).getPassword(),
    store: (provider, key) => entry(provider).setPassword(key),
    clear: provider => entry(provider).deletePassword(),
};
