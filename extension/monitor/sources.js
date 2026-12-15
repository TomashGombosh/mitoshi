import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {createMeters} from './meters.js';

function request(start, finish) {
    return new Promise((resolve, reject) => start((file, result) => {
        try {
            resolve(finish(file, result));
        } catch (error) {
            reject(error);
        }
    }));
}

async function read(path, cancellable) {
    const file = Gio.File.new_for_path(path);
    const [, contents] = await request(done => file.load_contents_async(cancellable, done),
        (source, result) => source.load_contents_finish(result));
    return new TextDecoder().decode(contents);
}

export async function diskOf(path, cancellable = null) {
    const file = Gio.File.new_for_path(path);
    const attributes = 'filesystem::used,filesystem::free';
    const info = await request(
        done => file.query_filesystem_info_async(attributes, GLib.PRIORITY_DEFAULT, cancellable, done),
        (source, result) => source.query_filesystem_info_finish(result));
    const usedBytes = info.get_attribute_uint64('filesystem::used');
    const freeBytes = info.get_attribute_uint64('filesystem::free');
    if (!usedBytes && !freeBytes)
        throw new Error('Disk capacity unavailable');
    return {path, usedBytes, freeBytes, usedPercent: 100 * usedBytes / (usedBytes + freeBytes)};
}

export function systemMeters(disks) {
    const cancellable = new Gio.Cancellable();
    const meters = createMeters({
        disks,
        processor: () => read('/proc/stat', cancellable),
        memory: () => read('/proc/meminfo', cancellable),
        disk: path => diskOf(path, cancellable),
        now: () => GLib.get_monotonic_time() / 1e6,
    });
    return {
        async read() {
            if (cancellable.is_cancelled())
                return null;
            const sample = await meters.read();
            return cancellable.is_cancelled() ? null : sample;
        },
        destroy: () => cancellable.cancel(),
    };
}
