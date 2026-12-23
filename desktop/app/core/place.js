const GAP = 8;

const within = (value, low, high) => Math.max(low, Math.min(value, high));

/**
 * Where the panel goes: beside the tray icon, on the side where the work area is,
 * and all of it inside. The icon is in the menu bar on macOS, and in the taskbar on
 * Windows, which can be at any edge.
 *
 * @param {{x: number, y: number, width: number, height: number}} icon
 * @param {{x: number, y: number, width: number, height: number}} area the display's work area
 * @param {{width: number, height: number}} size
 */
export function panelPlace(icon, area, {width, height}) {
    const middle = {x: icon.x + icon.width / 2, y: icon.y + icon.height / 2};
    const right = area.x + area.width;
    const bottom = area.y + area.height;
    let x = middle.x - width / 2;
    let y = middle.y - height / 2;
    if (middle.y < area.y)
        y = area.y;
    else if (middle.y >= bottom)
        y = bottom;
    else if (middle.x < area.x)
        x = area.x;
    else if (middle.x >= right)
        x = right;
    else
        // An icon in no bar, such as one the system hides in a list of its own.
        [x, y] = [right, middle.y < area.y + area.height / 2 ? area.y : bottom];
    return {
        x: Math.round(within(x, area.x + GAP, Math.max(area.x + GAP, right - width - GAP))),
        y: Math.round(within(y, area.y + GAP, Math.max(area.y + GAP, bottom - height - GAP))),
        width,
        height: Math.min(height, area.height - 2 * GAP),
    };
}
