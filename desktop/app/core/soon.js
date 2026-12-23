/** Calls `run` once, soon, however often it is asked for before then. */
export function soon(run) {
    let asked = false;
    return () => {
        if (asked)
            return;
        asked = true;
        setImmediate(() => {
            asked = false;
            run();
        });
    };
}
