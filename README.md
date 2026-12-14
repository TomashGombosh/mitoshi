# Mitoshi Cleaner · ミトシ

*Your silent guardian of memory.*

Mitoshi is a planned Ubuntu desktop widget for monitoring RAM and storage, helping with cleanup, and alerting you when resources run low. This repository currently contains the artwork and design notes.

## Desktop companion

Each transparent 256 × 256 PNG shows a different pose. The wolf's grey coat and ivory markings come from timber wolves. The crimson armor, gold trim, and emeralds draw on Blood Elf art from World of Warcraft.

| Watch · Normal operation | Guard · Rising memory pressure | Rest · Low usage |
| :---: | :---: | :---: |
| ![Seated wolf](assets/desktop/01-watch.png) | ![Standing armored wolf](assets/desktop/02-guard.png) | ![Reclining wolf](assets/desktop/03-rest.png) |
| **Howl · Critical alert** | **Patrol · Cleanup in progress** | **Play · Cleanup complete** |
| ![Howling wolf](assets/desktop/04-howl.png) | ![Wolf stepping forward](assets/desktop/05-patrol.png) | ![Wolf in a play bow](assets/desktop/06-play.png) |

The proposed default pose is Watch. Patrol doubles as the project emblem. A future version could change the gemstone from green to amber to red as memory pressure rises. The pose would also communicate the state without relying on color. All six current images use green gemstones.

## Ubuntu top bar

The wolf head uses a 16 × 16 grid. Use the [symbolic SVG](assets/top-bar/mitoshi-symbolic.svg) for theme-aware rendering or a fixed PNG for a [light panel](assets/top-bar/mitoshi-black.png) or [dark panel](assets/top-bar/mitoshi-white.png).

## Why Mitoshi?

Mitoshi (ミトシ) is a coined name built from the opening sounds of three Japanese verbs.

| Sound | Verb | Role |
| --- | --- | --- |
| Mi | 見守る (*mimamoru*) · watch over | Monitor resource use |
| To | 整える (*totonoeru*) · put in order | Help with cleanup |
| Shi | 知らせる (*shiraseru*) · inform | Notify the user |
