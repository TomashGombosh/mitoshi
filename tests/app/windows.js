// What the system itself says about a window, asked from outside the app.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import process from 'node:process';

import {screen} from 'electron';

// The number macOS gives a window, and Windows its handle.
function numberOf(window) {
    return process.platform === 'darwin'
        ? Number(window.getMediaSourceId().split(':')[1])
        : Number(window.getNativeWindowHandle().readBigUInt64LE(0));
}

const middleOf = ({x, y, width, height}) => ({x: Math.round(x + width / 2), y: Math.round(y + height / 2)});

const MAC = point => `
ObjC.import('AppKit');
$.NSApplication.sharedApplication;
const window = $.NSWindow.windowNumberAtPointBelowWindowWithWindowNumber($.NSMakePoint(${point.x}, ${point.y}), 0);
const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${process.pid});
JSON.stringify({window, inDock: Number(app.activationPolicy) === 0});`;

const WINDOWS = `
param([long]$Handle, [int]$X, [int]$Y)
Add-Type -Namespace Mitoshi -Name User -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct Point { public int X; public int Y; }
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint which);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr window, int index);
'@
[void][Mitoshi.User]::SetProcessDPIAware()
$point = New-Object Mitoshi.User+Point
$point.X = $X
$point.Y = $Y
$top = [Mitoshi.User]::GetAncestor([Mitoshi.User]::WindowFromPoint($point), 2)
$style = [Mitoshi.User]::GetWindowLong([IntPtr]$Handle, -20)
Write-Output "$($top.ToInt64()) $style"
`;

// The window's extended styles on Windows.
const TRANSPARENT = 0x20;
const TOOL_WINDOW = 0x80;
const APP_WINDOW = 0x40000;
const NO_ACTIVATE = 0x8000000;

/**
 * Asks the system which window a click in the middle of `window` would reach, and
 * how it lists the window.
 *
 * @returns {{takesClicks: boolean, isListed: boolean, takesFocus: boolean|null}}
 */
export function seenBySystem(window, folder) {
    const middle = middleOf(window.getBounds());
    if (process.platform === 'darwin') {
        // AppKit counts from the bottom of the main display.
        const point = {x: middle.x, y: screen.getPrimaryDisplay().bounds.height - middle.y};
        const {window: hit, inDock} = JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', MAC(point)],
            {encoding: 'utf8'}));
        // An app outside the Dock is not in the app switcher either, with any of its windows.
        return {takesClicks: Number(hit) === numberOf(window), isListed: inDock, takesFocus: null};
    }
    const script = join(folder, 'window.ps1');
    writeFileSync(script, WINDOWS);
    const {x, y} = screen.dipToScreenPoint(middle);
    const [hit, style] = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', script, String(numberOf(window)), String(x), String(y)], {encoding: 'utf8'}).trim().split(' ').map(Number);
    return {
        takesClicks: hit === numberOf(window) && (style & TRANSPARENT) === 0,
        isListed: (style & TOOL_WINDOW) === 0 || (style & APP_WINDOW) !== 0,
        takesFocus: (style & NO_ACTIVATE) === 0,
    };
}
