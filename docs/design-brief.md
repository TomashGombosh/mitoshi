# Mitoshi Cleaner: design brief (draft 3)

## The product

Mitoshi is a wolf who lives on an Ubuntu desktop and watches over a software developer's computer: processor, memory, disk space and leftover developer files. When something needs attention, he changes mood. The user opens a panel, sees his advice, ticks what to clean, confirms, and he cleans it.

The project is open source and public: https://github.com/TomashGombosh/mitoshi-cleaner

## The character

Mitoshi already exists: see the artwork in [`assets/`](../assets) and the previews in the [README](../README.md). Please continue this look.

- A grey timber wolf with ivory markings, crimson armour or cloth, gold trim and emeralds.
- A guardian: calm, watchful and friendly. He warns but never scares or nags.
- He must stay an original character. Don't add emblems, logos or copied designs from any game, film or brand.
- His everyday pose should be quiet and easy to ignore.
- He must be recognisable as a silhouette alone, down to 16 px.

## Where he appears

| Place | Size on screen | Notes |
|---|---|---|
| Desktop widget | about 256 × 256 px | The main character, on any wallpaper |
| Top bar icon | 16 × 16 px | One colour, head only |
| Panel header | about 96 × 96 px | Can reuse the desktop art if it reads well |
| App and repository icon | 512 × 512 px | Head or bust |

## Moods

Six poses are drawn, as 256 px PNG files in `assets/desktop/`.

| Pose | When it shows | Drawn |
|---|---|---|
| `watch` | Normal operation; the everyday pose | Yes |
| `rest` | Low usage | Yes |
| `guard` | Disk, memory or CPU is getting high | Yes |
| `howl` | Urgent, such as a nearly full disk | Yes |
| `patrol` | Cleaning is running | Yes |
| `play` | Cleaning finished | Yes |
| `puzzled` | A check or a cleanup failed; head tilted | No (nice to have) |

The moods must differ by pose, not only by colour.

## Already done

- The six poses above.
- The top bar wolf head: `assets/top-bar/mitoshi-symbolic.svg`, with black and white PNG versions.

## Still needed

1. **Larger desktop art:** each pose as `mitoshi-<pose>.png`, 512 × 512 px.
2. **Separate parts** for `watch`, `rest` and `guard` (see Animation).
3. **Top bar icons** for `guard`, `howl` and `patrol`: `mitoshi-<pose>-symbolic.svg`.
4. **App icon:** a head based on `patrol`, the project emblem, as a 512 px PNG.
5. **Panel mockup** in light and dark (see below).
6. **Small colour palette** with hex values, including colours for "safe", "needs rebuilding" and "permanent".
7. **Editable source files** with named layers.

## Technical rules

**Desktop art**
- PNG on a 512 × 512 canvas with a transparent background. It shows at 256 px, so this stays sharp on high-resolution screens.
- The same ground line and centre in every pose, so he doesn't jump when the mood changes.
- No text, and no shadow or glow that only works on one background.
- Readable on both very dark and very light wallpapers.

**Top bar icons**
- SVG drawn on a 16 × 16 grid.
- One flat colour, filled shapes only (convert strokes to outlines), no gradients. The system recolours them.

**Animation (first release)**

The code does the moving, so please supply still parts, not animated files.

| Animation | Poses | What we need from you |
|---|---|---|
| Breathing | `watch`, `rest`, `guard` | Nothing extra: the code gently stretches the whole wolf up from the ground line |
| Blinking | `watch`, `rest`, `guard` | Open and closed eyes as separate files |
| Ear twitch | `watch`, `rest`, `guard` | Each ear as a separate file, with a mark showing the point it turns around |

For each of those three poses, export these as well as the assembled image:

- `mitoshi-<pose>-base.png`: the wolf without ears and eyes
- `mitoshi-<pose>-ear-left.png` and `mitoshi-<pose>-ear-right.png`
- `mitoshi-<pose>-eyes-open.png` and `mitoshi-<pose>-eyes-closed.png`
- `mitoshi-<pose>-front.png`, only if a crown or armour overlaps an ear or eye

Every part uses the same 512 × 512 canvas, so the parts line up when stacked. Paint the head complete behind the ears, so no gap appears when an ear moves.

## Panel mockup

About 420 px wide. It opens when the user clicks the wolf. Please show these screens:

1. **Overview:** the wolf, three meters (CPU, memory, disk) and a short line of advice.
2. **Advice list:** each item has a checkbox, a name, its size, what is lost, and a risk label (safe, needs rebuilding, permanent). Some items are locked, with a reason such as "in use" or "has unsaved changes". Total selected size and a **Submit** button. Each item has an **Explain** button, and large folders Mitoshi won't delete have an **Open folder** button instead of a checkbox.
3. **Confirmation:** exactly what will be removed, with permanent items called out.
4. **Cleaning and result:** progress, then how much space was freed and anything skipped.
5. **Empty and error states:** nothing to clean, and a check that failed.
6. **First run:** choose your project folders, with suggested ones to accept.
7. **Explanation:** a short AI answer under an item, with loading, error and "not set up" states.
8. **Extra setup needed:** an item that needs a separately installed helper, with how to get it.

Settings (folders, ignore list, AI key) use the standard GNOME preferences window and need no custom design.

Follow the Ubuntu (GNOME) look and support light and dark. Keep layouts to simple rows and columns with rounded boxes, because the panel toolkit supports only a small part of CSS. Never show risk by colour alone.

## Rights (agree before starting)

The artwork will be published under **CC BY 4.0** (Creative Commons Attribution). Anyone may use and change it, including commercially, as long as they credit you. The code uses the MIT licence, and we plan to publish on the GNOME Extensions website.

Please confirm that you agree, that the work is original, and how you'd like to be credited. Please say if you use AI tools for any part.
