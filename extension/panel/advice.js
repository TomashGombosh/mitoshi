import {createFinding, Kind, mayBePreselected} from '../engine/domain/finding.js';

/** The engine's checks, in the order the panel lists them, with their titles. */
export const CHECKS = [
    ['worktrees', 'Git worktrees'],
    ['leftovers', 'Build and dependency folders'],
    ['caches', 'Caches'],
    ['Podman images', 'Podman images'],
    ['Podman volumes', 'Podman volumes'],
    ['emulators', 'Android emulators'],
    ['Trash', 'Trash'],
    ['system files', 'System files'],
    ['large folders', 'Large folders'],
];

/** What each risk is called, and the system icon beside it. */
export const RISKS = {
    safe: {label: 'Safe', icon: 'object-select-symbolic'},
    rebuild: {label: 'Needs rebuilding', icon: 'view-refresh-symbolic'},
    permanent: {label: 'Permanent', icon: 'dialog-warning-symbolic'},
    manual: {label: 'Manual review', icon: 'folder-open-symbolic'},
};

/**
 * The risk tag the user sees. Caches come back by themselves; other items that
 * can be made again need a build or a download the user starts.
 */
export function riskOf(finding, check) {
    if (finding.kind === Kind.REPORT)
        return 'manual';
    if (finding.kind === Kind.PERMANENT)
        return 'permanent';
    return check === 'caches' || finding.details?.cache === true ? 'safe' : 'rebuild';
}

/** Where to get the helper, if items of these need it installed first. */
export const setupOf = findings => findings.find(finding => finding.details?.setup)?.details.setup ?? null;

/** Whether removing these asks for the user's password. */
export const asksPassword = findings => findings.some(finding => finding.details?.needsPassword === true);

/** How a meter is coloured: the wolf's mood names what is high. */
export function toneOf(mood, reason) {
    if (!mood.reasons.includes(reason))
        return 'normal';
    return mood.pose === 'howl' ? 'critical' : 'warning';
}

const NO_FOLDERS = 'No project folders are chosen yet';

const SNAPSHOT_VERSION = 1;

const isText = value => typeof value === 'string';

function savedFinding(value) {
    if (!Array.isArray(value?.blockers) || !value.blockers.every(isText))
        throw new Error('A saved item has no list of reasons it is locked');
    if (value.details === null || typeof value.details !== 'object' || Array.isArray(value.details))
        throw new Error('A saved item has no details');
    return createFinding(value);
}

/**
 * A saved scan, checked as closely as one the engine prints, since anything
 * may have changed the file. Throws if it cannot be used.
 */
export function readSnapshot(value) {
    if (value?.version !== SNAPSHOT_VERSION)
        throw new Error('The saved scan is from another version');
    if (!Number.isFinite(value.finishedAt) || !(value.failure === null || isText(value.failure)) ||
        !Array.isArray(value.lines))
        throw new Error('The saved scan is incomplete');
    const checks = new Set(CHECKS.map(([check]) => check));
    const lines = value.lines.map(line => {
        if (!checks.has(line?.check) || !Array.isArray(line.findings) || !Array.isArray(line.errors) ||
            !line.errors.every(error => isText(error?.cleaner) && isText(error.message)))
            throw new Error('The saved scan has a check that cannot be read');
        return {
            check: line.check,
            findings: line.findings.map(savedFinding),
            errors: line.errors.map(({cleaner, message}) => ({cleaner, message})),
        };
    });
    return {finishedAt: value.finishedAt, failure: value.failure, lines};
}

/** Whether the user may tick it: Mitoshi never removes reports or locked items. */
export const selectable = finding => finding.kind !== Kind.REPORT && finding.blockers.length === 0;

const sum = findings => findings.reduce((total, finding) => total + finding.sizeBytes, 0);

/**
 * Leaves out items inside another of the items, such as a build folder in a
 * worktree: removing the outer one frees both, so its space counts once.
 */
export function outermost(findings) {
    const inside = (finding, other) => other !== finding && Boolean(other.details?.path) &&
        Boolean(finding.details?.path?.startsWith(`${other.details.path}/`));
    return findings.filter(finding => !findings.some(other => inside(finding, other)));
}

/** A reason or message as a sentence: capital first, full stop last. */
export function sentence(text) {
    const trimmed = text.trim();
    if (trimmed === '')
        return '';
    const capital = `${trimmed[0].toUpperCase()}${trimmed.slice(1)}`;
    return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}

/**
 * What the last scan found, check by check, and what the user ticked. Ticks
 * are kept by id across scans: an id stands for exactly what the user saw.
 */
export class Advice {
    constructor() {
        this._choices = new Map();
        // Whether items that can be made again start ticked. Not until the settings say so.
        this.preselect = false;
        this.reset();
    }

    /** Forgets the findings, not the ticks or the setting. */
    reset() {
        this.groups = new Map();
        this._errors = new Map();
        this._fresh = new Set();
        this.scanning = false;
        this.failure = null;
        this.finishedAt = null;
    }

    /**
     * A new scan starts. The last one's findings stay until each check
     * reports again, so the list never empties while it refreshes.
     */
    start() {
        this._fresh = new Set();
        this.scanning = true;
        this.failure = null;
    }

    /**
     * Adds the line the engine printed for one finished check. Items that can
     * be ticked come first, the largest first.
     */
    add({check, findings, errors}) {
        this.groups.set(check, [...findings].sort((a, b) =>
            Number(selectable(b)) - Number(selectable(a)) || b.sizeBytes - a.sizeBytes));
        this._errors.set(check, errors);
        this._fresh.add(check);
    }

    /**
     * @param {number} at wall-clock seconds
     * @param {string|null} failure why the engine stopped
     */
    finish(at, failure = null) {
        this.scanning = false;
        this.finishedAt = at;
        this.failure = failure;
        // A check that no longer reports has nothing to show.
        if (failure === null) {
            for (const check of [...this.groups.keys()].filter(check => !this._fresh.has(check))) {
                this.groups.delete(check);
                this._errors.delete(check);
            }
        }
    }

    /** The scan was stopped: what it found so far stays. */
    stop() {
        this.scanning = false;
    }

    get checksDone() {
        return this._fresh.size;
    }

    /** Problems the checks reported, such as a repository that could not be read. */
    get errors() {
        return [...this._errors.values()].flat();
    }

    /** What to keep of the last scan, to show it again after the screen was locked. */
    snapshot() {
        return {
            version: SNAPSHOT_VERSION,
            finishedAt: this.finishedAt,
            failure: this.failure,
            lines: [...this.groups].map(([check, findings]) => ({check, findings, errors: this._errors.get(check)})),
        };
    }

    /** @param {{finishedAt: number, failure: string|null, lines: object[]}} snapshot from `readSnapshot` */
    restore({finishedAt, failure, lines}) {
        this.reset();
        lines.forEach(line => this.add(line));
        this.finish(finishedAt, failure);
    }

    /** Groups in the panel's order, with their titles, as far as they have arrived. */
    get sections() {
        return CHECKS.filter(([check]) => this.groups.get(check)?.length > 0)
            .map(([check, title]) => ({check, title, findings: this.groups.get(check)}));
    }

    get findings() {
        return this.sections.flatMap(section => section.findings);
    }

    isSelected(finding) {
        if (!selectable(finding))
            return false;
        return this._choices.get(finding.id) ?? (this.preselect && mayBePreselected(finding));
    }

    choose(finding, selected) {
        if (selectable(finding))
            this._choices.set(finding.id, selected);
    }

    /** The ticked items, in the order they are listed. */
    get selection() {
        return this.findings.filter(finding => this.isSelected(finding));
    }

    get selectedBytes() {
        return sum(outermost(this.selection));
    }

    /** Space the user could free: items that may be removed now. */
    get cleanableBytes() {
        return sum(outermost(this.findings.filter(selectable)));
    }

    /** Whether project folders still have to be chosen before worktrees and build folders are checked. */
    get needsFolders() {
        return this.errors.some(error => error.message === NO_FOLDERS);
    }

    /** Problems to show, without the missing project folders, which get their own line. */
    get problems() {
        return this.errors.filter(error => error.message !== NO_FOLDERS);
    }

    /** A finished scan that found nothing and could check everything. */
    get empty() {
        return !this.scanning && this.finishedAt !== null && this.failure === null &&
            this.findings.length === 0 && this.errors.length === 0;
    }
}

const AGES = [['day', 24 * 60 * 60], ['hour', 60 * 60], ['minute', 60]];

/**
 * The line under the overview saying how fresh the advice is.
 *
 * @param {Advice} advice
 * @param {number} now wall-clock seconds
 */
export function checkedText(advice, now) {
    if (advice.scanning)
        return `Checking… ${advice.checksDone} of ${CHECKS.length}`;
    if (advice.finishedAt === null)
        return 'Not checked yet';
    const seconds = now - advice.finishedAt;
    for (const [unit, length] of AGES) {
        const count = Math.floor(seconds / length);
        if (count >= 1) {
            const article = unit === 'hour' ? 'an' : 'a';
            return count === 1 ? `Checked ${article} ${unit} ago` : `Checked ${count} ${unit}s ago`;
        }
    }
    // Also when the clock was turned back.
    return 'Checked just now';
}

const TITLES = {
    howl: {disk: 'Disk almost full', memory: 'Memory almost full'},
    guard: {disk: 'Disk space is running low', memory: 'Memory is running low', cpu: 'The processor is busy'},
};

/**
 * The overview's title and sentence, from the wolf's mood and the advice.
 *
 * @param {object} state
 * @param {{pose: string, reasons: string[]}} state.mood
 * @param {Advice} state.advice
 * @param {string|null} state.diskFree the free space on the fullest disk, written out
 * @param {(bytes: number) => string} state.size how to write an amount
 */
export function overviewCopy({mood, advice, diskFree, size}) {
    const title = TITLES[mood.pose]?.[mood.reasons[0]] ?? (mood.pose === 'rest' ? 'All quiet' : 'All is well');
    const left = mood.reasons.includes('disk') && diskFree ? `You have ${diskFree} left. ` : '';
    let sentence;
    if (advice.failure !== null)
        sentence = 'Mitoshi couldn’t look for files to clean.';
    else if (advice.cleanableBytes > 0)
        sentence = `${left}Review ${size(advice.cleanableBytes)} of cleanup options.`;
    else if (advice.scanning || advice.finishedAt === null)
        sentence = `${left}Looking for files you can clean…`;
    else
        sentence = `${left}Nothing needs cleaning right now.`;
    return {title, sentence};
}

/**
 * Follows `clean --each` lines: what is being removed, and how far along.
 */
export class Cleaning {
    constructor(selection) {
        this.total = selection.length;
        this.asksPassword = asksPassword(selection);
        this.current = null;
        this.finished = 0;
        this.result = null;
    }

    /** @returns {boolean} whether this line ended the cleaning */
    add(line) {
        if (line.event === 'removing')
            this.current = line.label;
        else if (line.event === 'removed' || line.event === 'skipped')
            this.finished++;
        else if (line.event === 'done')
            this.result = line;
        return this.result !== null;
    }

    get fraction() {
        return this.total === 0 ? 0 : Math.min(1, this.finished / this.total);
    }

    get status() {
        if (this.current === null)
            return 'Checking each item again before removing it';
        return `Removing ${this.current} · ${Math.min(this.finished + 1, this.total)} of ${this.total}`;
    }
}
