import Gio from 'gi://Gio';

/**
 * Whether the computer runs on battery or in power saver, as UPower and the
 * power profiles report them. What cannot be found out counts as neither.
 */
export class Power {
    constructor() {
        this._cancellable = new Gio.Cancellable();
        this._profiles = Gio.PowerProfileMonitor.dup_default();
        // The proxy keeps its properties up to date as UPower announces changes.
        Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
            'org.freedesktop.UPower', '/org/freedesktop/UPower', 'org.freedesktop.UPower',
            this._cancellable, (_source, answer) => {
                try {
                    this._upower = Gio.DBusProxy.new_for_bus_finish(answer);
                } catch (error) {
                    if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        logError(error, 'Mitoshi could not ask UPower about the battery');
                }
            });
    }

    get onBattery() {
        return this._upower?.get_cached_property('OnBattery')?.unpack() ?? false;
    }

    get powerSaver() {
        return this._profiles?.power_saver_enabled ?? false;
    }

    destroy() {
        this._cancellable.cancel();
        this._upower = null;
        this._profiles = null;
    }
}
