// Load libsecret only when the user chooses a keyring operation.
async function access(provider, operation) {
    const {default: Secret} = await import('gi://Secret?version=1');
    const schema = Secret.Schema.new('io.github.tomashgombosh.Mitoshi.Explain',
        Secret.SchemaFlags.NONE, {provider: Secret.SchemaAttributeType.STRING});
    return new Promise((resolve, reject) => {
        const finish = complete => (_source, result) => {
            try {
                resolve(complete(result));
            } catch (error) {
                reject(error);
            }
        };
        operation(Secret, schema, {provider}, finish);
    });
}

export const lookupKey = (provider, cancellable) => access(provider, (secret, schema, attributes, finish) =>
    secret.password_lookup(schema, attributes, cancellable, finish(secret.password_lookup_finish)));

export const storeKey = (provider, key) => access(provider, (secret, schema, attributes, finish) =>
    secret.password_store(schema, attributes, secret.COLLECTION_DEFAULT, `Mitoshi — ${provider}`,
        key, null, finish(secret.password_store_finish)));

export const clearKey = provider => access(provider, (secret, schema, attributes, finish) =>
    secret.password_clear(schema, attributes, null, finish(secret.password_clear_finish)));
