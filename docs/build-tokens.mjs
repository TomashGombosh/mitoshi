// Run with Node 22+ from any directory. No third-party packages.
import {readFileSync, writeFileSync} from 'node:fs';
import {URL} from 'node:url';
import process from 'node:process';
const file = ext => new URL('../assets/design-tokens.' + ext, import.meta.url);
const {primitive, semantic, component} = JSON.parse(readFileSync(file('json'), 'utf8'));
function block(selector, tokens, raw = false) {
    const lines = Object.entries(tokens).map(([name, value]) =>
        '  --' + name + ': ' + (raw ? value : 'var(--' + value + ')') + ';');
    return selector + ' {\n' + lines.join('\n') + '\n}\n';
}
function luminance(hex) {
    const rgb = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255)
        .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
}
let css = '/* Generated from design-tokens.json by docs/build-tokens.mjs */\n' + block(':root', primitive, true);
for (const [theme, aliases] of Object.entries(semantic)) {
    for (const name of Object.values(aliases))
        if (!Object.hasOwn(primitive, name)) throw Error('Unknown primitive ' + name);
    for (const key of Object.values(component))
        if (!Object.hasOwn(aliases, key)) throw Error('Unknown role ' + key);
    function contrast(fg, bg, min = 4.5) {
        const a = luminance(primitive[aliases[fg]]);
        const b = luminance(primitive[aliases[bg]]);
        if (!((Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= min))
            throw Error([theme, fg, bg].join(' / '));
    }
    for (const bg of ['surface','raised']) {
        for (const fg of ['text','muted','positive','warning','critical','link'])
            contrast(fg, bg);
        for (const fg of ['focus','meter']) contrast(fg,bg,3);
    }
    for (const bg of ['action','hover','pressed','destructive','danger-hover','danger-pressed'])
        contrast('on-action',bg);
    // Redeclare component aliases at each theme boundary to support nested previews.
    css += block(theme === 'light' ? ':root, .light' : '.dark', {...aliases,...component});
}
if (process.argv.includes('--check')) {
    if (readFileSync(file('css'),'utf8') !== css) throw Error('Regenerate design-tokens.css');
} else writeFileSync(file('css'),css);
