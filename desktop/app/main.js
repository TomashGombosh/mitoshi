import {fileURLToPath} from 'node:url';

import {app, net} from 'electron';

import {startApp} from './app.js';
import {appEngine, nodeCommand} from './core/engine.js';
import {placesOn} from './core/places.js';
import {systemMeters} from './core/readings.js';
import {keys} from './shell/keys.js';
import {login, notify, openFolder, power} from './shell/system.js';

startApp({
    places: placesOn(),
    engine: appEngine(nodeCommand(fileURLToPath(new URL('../engine/main.js', import.meta.url)))),
    meters: systemMeters(),
    fetch: (url, options) => net.fetch(url, options),
    keys,
    login,
    notify,
    openFolder,
    power,
}).catch(error => {
    // Without its parts there is nothing to click, so staying would only look broken.
    console.error(error);
    app.exit(1);
});
