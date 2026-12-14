// The painted canvases are 512 px square. Ear pivots are pixels from the top
// left, as in assets/desktop/pivots.json.
export const poses = {
    watch: {left: [260, 73], right: [341, 73]},
    guard: {left: [366, 78], right: [444, 77]},
    rest: {left: [304, 180], right: [374, 155]},
};
// Poses drawn as one picture, without moving parts.
export const stills = ['howl', 'patrol', 'play'];
// Poses with a part painted in front of the ears and eyes.
export const fronts = ['rest'];
export const ground = 500 / 512;

const EAR_DEGREES = 6;
const HALF_BREATH_MS = 2600;

// Schedule one shot at a time. The adapter owns the visual transitions.
// schedule(ms, callback) returns a cancellation function.
export function startMotion(view, schedule, random = Math.random) {
    const pending = new Set();
    let stopped = false;

    function after(ms, fn) {
        if (stopped)
            return;
        const cancel = schedule(Math.round(ms), () => {
            pending.delete(cancel);
            if (!stopped)
                fn();
        });
        pending.add(cancel);
    }

    function breathe(inhale) {
        view.breathe(inhale ? 1.018 : 1, HALF_BREATH_MS);
        after(HALF_BREATH_MS, () => breathe(!inhale));
    }

    function blink() {
        view.closeEyes(true);
        after(125, () => {
            view.closeEyes(false);
            after(3200 + random() * 4600, blink);
        });
    }

    function twitch() {
        const side = random() < 0.5 ? 'left' : 'right';
        view.turn(side, side === 'left' ? -EAR_DEGREES : EAR_DEGREES, 95);
        after(105, () => view.turn(side, 0, 190));
        after(15000 + random() * 23000, twitch);
    }

    breathe(true);
    after(1800 + random() * 3000, blink);
    after(5000 + random() * 9000, twitch);

    return () => {
        if (stopped)
            return;
        stopped = true;
        for (const cancel of pending)
            cancel();
        pending.clear();
        view.reset();
    };
}
