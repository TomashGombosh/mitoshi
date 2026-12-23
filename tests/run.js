import Gio from 'gi://Gio';
import System from 'system';

import {tests} from './harness.js';

// `ui` also needs a display; the others need only GJS (and dpkg-deb). Node.js runs
// `engine` too, against the engine in desktop/.
const suites = System.programArgs.length > 0 ? System.programArgs : ['engine', 'settings', 'monitor', 'panel', 'helper'];
for (const suite of suites) {
    const directory = Gio.File.new_for_uri(import.meta.url).get_parent().get_child(suite);
    const entries = directory.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    let info;
    while ((info = entries.next_file(null)) !== null) {
        if (info.get_name().endsWith('.test.js'))
            await import(directory.get_child(info.get_name()).get_uri());
    }
}

let failures = 0;
for (const {name, run} of tests) {
    try {
        await run();
        print(`ok   ${name}`);
    } catch (error) {
        failures++;
        print(`FAIL ${name}: ${error.message}\n${error.stack}`);
    }
}

print(`${tests.length - failures} passed, ${failures} failed`);
// No tests at all means discovery broke, which must not pass.
System.exit(failures > 0 || tests.length === 0 ? 1 : 0);
