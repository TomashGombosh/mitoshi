// What Electron is started with for the checks. A failure ends the run at once,
// where Electron would wait with a dialog for someone to read it.
import process from 'node:process';

import {app, dialog} from 'electron';

function fail(error) {
    console.error(error);
    app.exit(1);
}

dialog.showErrorBox = (title, content) => fail(`${title}\n${content}`);
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
try {
    // Awaited, so that the app is set up before Electron is ready, as in main.js.
    await import('./checks.js');
} catch (error) {
    fail(error);
}
