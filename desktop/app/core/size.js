const UNITS = ['kB', 'MB', 'GB', 'TB', 'PB'];

/** An amount as GNOME writes it, so that both panels show the same figures. */
export function size(bytes) {
    if (bytes < 1000)
        return bytes === 1 ? '1 byte' : `${bytes} bytes`;
    const power = Math.min(UNITS.length, Math.floor(Math.log10(bytes) / 3));
    return `${(bytes / 1000 ** power).toFixed(1)}\u00a0${UNITS[power - 1]}`;
}

export const percent = value => value < 10 && value > 0 ? `${value.toFixed(1)}%` : `${Math.round(value)}%`;
