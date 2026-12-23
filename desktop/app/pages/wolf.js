import {fronts, ground, poses, startMotion} from '../../../extension/wolf/motion.js';

const CANVAS = 512;
const wolf = document.getElementById('wolf');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let shown = null;
let stop = null;

wolf.style.transformOrigin = `50% ${ground * 100}%`;

function layer(name) {
    const image = new Image();
    image.alt = '';
    image.src = `/extension/wolf/${name}.png`;
    wolf.append(image);
    return image;
}

const turn = (element, transform, ms, easing) => {
    element.style.transition = ms ? `transform ${ms}ms ${easing}` : 'none';
    element.style.transform = transform;
};

function stand(pose) {
    wolf.replaceChildren();
    if (!Object.hasOwn(poses, pose)) {
        layer(`mitoshi-${pose}`);
        return null;
    }
    layer(`mitoshi-${pose}-base`);
    const ears = Object.fromEntries(Object.entries(poses[pose]).map(([side, [x, y]]) => {
        const ear = layer(`mitoshi-${pose}-ear-${side}`);
        ear.style.transformOrigin = `${x / CANVAS * 100}% ${y / CANVAS * 100}%`;
        return [side, ear];
    }));
    const open = layer(`mitoshi-${pose}-eyes-open`);
    const closed = layer(`mitoshi-${pose}-eyes-closed`);
    if (fronts.includes(pose))
        layer(`mitoshi-${pose}-front`);
    const closeEyes = value => {
        open.hidden = value;
        closed.hidden = !value;
    };
    closeEyes(false);
    return {
        breathe: (scale, ms) => turn(wolf, `scaleY(${scale})`, ms, 'ease-in-out'),
        turn: (side, angle, ms) => turn(ears[side], `rotate(${angle}deg)`, ms, 'ease-out'),
        closeEyes,
        reset() {
            [wolf, ...Object.values(ears)].forEach(part => turn(part, 'none', 0));
            closeEyes(false);
        },
    };
}

function schedule(ms, run) {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
}

let view = null;

// Moves only where someone can see it and has not asked the system for less motion.
function sync() {
    if (view && !document.hidden && !reduced.matches) {
        stop ??= startMotion(view, schedule);
        return;
    }
    stop?.();
    stop = null;
}

document.addEventListener('visibilitychange', sync);
reduced.addEventListener('change', sync);
window.mitoshi.follow(({pose}) => {
    if (pose === shown)
        return;
    stop?.();
    stop = null;
    shown = pose;
    view = stand(pose);
    sync();
});
