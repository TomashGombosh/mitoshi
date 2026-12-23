// The modules shared with the extension report what went wrong with GJS's `logError`.
globalThis.logError = (error, message) => console.error(`${message}:`, error);
