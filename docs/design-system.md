# Mitoshi design system

[Try the 15 panel states](panel.html) · [Brand](brand-guidelines.md) · [Token source](../assets/design-tokens.json) · [CSS](../assets/design-tokens.css)

## Foundations

The JSON has three levels. Primitives define raw values. Semantic roles map those values to each theme. Component aliases map controls to roles. For example, a permanent risk uses `permanent → critical → red` in light mode and `permanent → critical → rose` in dark mode.

Edit the JSON and run `node docs/build-tokens.mjs` from the repository root. Run `node docs/build-tokens.mjs --check` to detect drift, broken aliases and low contrast. Use Node 22 or later. The mockup imports the CSS directly. GNOME Shell developers should resolve aliases to values for St widgets and use native focus and theme settings. CSS variables apply to the web preview only.

| Role | Light | Dark |
| --- | --- | --- |
| Surface / raised | #F5F5F5 / #FFFFFF | #272729 / #37373B |
| Text / muted | #202124 / #55575D | #FAFAFA / #CBCBCF |
| Focus | #125EB3 | #9DCBFF |
| Safe | #176340 | #80E5B5 |
| Needs rebuilding | #864700 | #FFCA81 |
| Permanent | #AC2230 | #FF9B9E |

Each risk has a system icon beside its name, in the same colour: `object-select-symbolic`, `view-refresh-symbolic`, `dialog-warning-symbolic` and, for manual review, `folder-open-symbolic`. The web sample shows text symbols in their place.

Use Ubuntu or Cantarell with a system fallback. Body 14 px regular, supporting copy 13 px regular, row names 14 px semibold and headings 17 px bold. Use 1.45 line spacing and tabular numerals for amounts. Respect larger system text. Use a 4 px spacing unit, 8 px between controls, 12 px row padding, 16 px outer padding and 24 px between sections. Radius is 10 px for controls, 14 px for cards and 22 px for panels.

## Controls

| Component | Anatomy and variants | Behaviour |
| --- | --- | --- |
| Panel | 420 px maximum, 96 px wolf, title and one sentence | Stack rows. Wrap long names and scroll the list before hiding actions. |
| Meter | Label, current value, maximum or percentage, 7 px track | Announce the number. Use text for warnings. Show unavailable readings as unknown. |
| Advice row | Checkbox, name, size, loss, risk and Explain | Disable locked rows with a reason. Use Open folder alone for manual review instead of a checkbox. |
| Action | 40 px high, 16 px horizontal inset, semibold | One primary action. Use a destructive action for permanent confirmation. |
| Selection | Checked, unchecked, locked | Never preselect permanent items. Exclude locked items and recalculate totals after each change. |
| Confirmation | Selection, exact ignored files and total | Back preserves selection. Confirm starts a recheck. Skip items whose state changed. |
| Explain | Inline text, request preview, loading, error and off | No preselection or file operations. Send only after consent. Keep credentials and home paths out. |
| Progress | Numeric progress and current item | Disable repeat submission. Announce results once. Show freed and skipped separately. |

### Interaction states

The primary action uses Pine, Spruce on hover and Forest while pressed. Destructive actions use Red, Wine and Oxblood. Focus adds a 3 px ring with 2 px clearance. Disabled controls ignore pointer input and explain the blocker. Loading retains a short text label. Prioritise disabled, loading, pressed, focus, hover, default. Keep active focus visible throughout keyboard navigation. Use native buttons and checkboxes, Space to toggle, Enter to activate and Escape to return without confirming. Keep body text contrast at least 4.5 to 1 and focus and meters at least 3 to 1. The web sample is a design review surface, not the shell implementation.

## Character and motion

Use Watch for everyday activity, Rest for low usage, Guard for increasing pressure, Howl for urgency, Patrol for cleaning and Play for success. Use the Watch image and explicit error copy when a scan fails. The optional puzzled pose is reserved. Only urgent events merit a notification, at most once daily.

The 512 px painted canvases share centre x = 256 and ground y = 500. Use a 256 px display box. Stack base, left and right ears, one eye state, then the Rest crown. Left and right are viewer-relative. [Ear pivots](../assets/desktop/pivots.json) use pixels from the top left. Divide by 512 for normalized anchors. Rotate ears by up to 6 degrees. A breath scales vertically to 1.018 over half a 5.2 s cycle. A blink lasts 125 ms. Ear motion takes 95 ms out and 190 ms back. Stop timers and restore the open pose when hidden or reduced motion is enabled.

### Editable artwork

Open each [desktop SVG](../assets/desktop/) in Inkscape with its linked PNGs beside it. The animation masters contain separate named layers and hidden pivot guides. Hide open eyes before enabling closed eyes. Other painted masters have editable clipping masks over the original raster paint. The [portrait](../assets/mitoshi-app.svg) follows the same pattern. The symbolic icons and [mark](../assets/mitoshi-mark.svg) are vector paths. The panel source is editable HTML, CSS and JavaScript.
