# Mitoshi Cleaner: design brief (draft 2)

## The product

Mitoshi is a wolf who lives on an Ubuntu desktop and watches over a software developer's computer: processor, memory, disk space and leftover developer files. When something needs attention, he changes mood. The user opens a panel, sees his advice, ticks what to clean, confirms, and he cleans it.

The project is open source and public: https://github.com/TomashGombosh/mitoshi-cleaner

## The character

- A wolf guardian: calm, watchful and friendly. He warns but never scares or nags.
- An original character. Please don't base him on an existing mascot, game, film or brand.
- He sits on the screen all day, so his resting pose should be quiet and easy to ignore.
- He must be recognisable as a silhouette alone, down to 16 px.

## Where he appears

| Place | Size on screen | Notes |
|---|---|---|
| Desktop widget | about 256 × 256 px | The main character, on any wallpaper |
| Top bar icon | 16 × 16 px | One colour, head only |
| Panel header | about 96 × 96 px | Can reuse the desktop art if it reads well |
| App and repository icon | 512 × 512 px | Head or bust |

## Moods

| State | When it shows | What it should feel like | Priority |
|---|---|---|---|
| `sleeping` | All is well | Curled up, peaceful | Must have |
| `alert` | Disk, memory or CPU is getting high | Head up, ears forward | Must have |
| `howling` | Urgent, such as a nearly full disk | Howling: clear, not aggressive | Must have |
| `hunting` | Cleaning is running | Focused, in motion | Must have |
| `proud` | Cleaning finished | Pleased, relaxed | Nice to have |
| `puzzled` | A check or a cleanup failed | Head tilted | Nice to have |

The moods must differ by pose, not only by colour.

## Deliverables

1. **Desktop art**, one SVG per state: `mitoshi-<state>.svg`
2. **Top bar icons**, one per must-have state: `mitoshi-<state>-symbolic.svg`
3. **App icon**: `mitoshi-app.svg`, plus a 512 px PNG
4. **Panel mockup** in light and dark (see below)
5. **Small colour palette** with hex values, including colours for "safe", "needs rebuilding" and "permanent"
6. **Editable source file** (Figma or similar) with named layers

## Technical rules

**Desktop art**
- SVG on a 512 × 512 canvas with a transparent background.
- The same ground line and centre in every state, so he doesn't jump when the mood changes.
- Vector shapes and simple gradients only: no embedded bitmaps, filters, blur, text or fonts.
- Readable on both very dark and very light wallpapers, for example with a thin rim around the silhouette.

**Top bar icons**
- Drawn on a 16 × 16 grid.
- One flat colour, filled shapes only (convert strokes to outlines), no gradients. The system recolours them.

**Animation (first release)**

The code does the moving, so please supply still parts, not animated files.

| Animation | Moods | What we need from you |
|---|---|---|
| Breathing | `sleeping`, `alert` | Nothing extra: the code gently stretches the whole wolf up from the ground line |
| Blinking | `alert` | Open and closed eyes as separate files |
| Ear twitch | `sleeping`, `alert` | Each ear as a separate file, with a mark showing the point it turns around |

For `sleeping` and `alert`, export these as well as the assembled image:

- `mitoshi-<state>-base.svg`: the wolf without ears (and, for `alert`, without eyes)
- `mitoshi-<state>-ear-left.svg` and `mitoshi-<state>-ear-right.svg`
- `mitoshi-alert-eyes-open.svg` and `mitoshi-alert-eyes-closed.svg`

Every part uses the same 512 × 512 canvas, so the parts line up when stacked. Draw the head complete behind the ears, so no gap appears when an ear moves.

More animation may come later, so keep the head, body and tail on separate named layers too.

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
