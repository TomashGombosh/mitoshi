// The SVG viewBox is 512 square. Pivots are in canvas coordinates.
export const poses = {
    sleeping: {left: [145.16, 267.6], right: [282.92, 267.6]},
    alert: {left: [174, 140], right: [338, 140]},
};
export const ground = 464 / 512;

// Schedule one shot at a time. The adapter owns the visual transitions.
// schedule(ms, callback) returns a cancellation function.
export function startMotion(mood, view, schedule, random = Math.random) {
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

    const sleeping = mood === 'sleeping';
    const halfCycle = sleeping ? 2600 : 2050;
    function breathe(inhale) {
        view.breathe(inhale ? 1.018 : 1, halfCycle);
        after(halfCycle, () => breathe(!inhale));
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
        view.turn(side, side === 'left' ? -9 : 9, 95);
        after(105, () => view.turn(side, 0, 190));
        after(15000 + random() * 23000, twitch);
    }

    breathe(true);
    if (!sleeping)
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
