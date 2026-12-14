import {Kind, mayBePreselected} from '../engine/domain/finding.js';

/** The engine's checks, in the order the panel lists them, with their titles. */
export const CHECKS = [
    ['worktrees', 'Git worktrees'],
    ['leftovers', 'Build and dependency folders'],
    ['caches', 'Caches'],
    ['Podman images', 'Podman images'],
    ['Podman volumes', 'Podman volumes'],
    ['emulators', 'Android emulators'],
    ['Trash', 'Trash'],
    ['large folders', 'Large folders'],
];

export const RISKS = {
    safe: '✓ Safe',
    rebuild: '↻ Needs rebuilding',
    permanent: '! Permanent',
    manual: '↗ Manual review',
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
    return check === 'caches' ? 'safe' : 'rebuild';
}

/** How a meter is coloured: the wolf's mood names what is high. */
export function toneOf(mood, reason) {
    if (!mood.reasons.includes(reason))
        return 'normal';
    return mood.pose === 'howl' ? 'critical' : 'warning';
}

const NO_FOLDERS = 'No project folders are chosen yet';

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
 * What one scan found, check by check, and what the user ticked. Ticks are
 * kept by id across scans: an id stands for exactly what the user saw.
 */
export class Advice {
    constructor() {
        this._choices = new Map();
        this.reset();
    }

    /** Forgets the findings, not the ticks, as a new scan starts. */
    reset() {
        this.groups = new Map();
        this.errors = [];
        this.scanning = false;
        this.failure = null;
        this.finishedAt = null;
    }

    start() {
        this.reset();
        this.scanning = true;
    }

    /**
     * Adds the line the engine printed for one finished check. Items that can
     * be ticked come first, the largest first.
     */
    add({check, findings, errors}) {
        this.groups.set(check, [...findings].sort((a, b) =>
            Number(selectable(b)) - Number(selectable(a)) || b.sizeBytes - a.sizeBytes));
        this.errors.push(...errors);
    }

    /** @param {number} at seconds; @param {string|null} failure why the engine stopped */
    finish(at, failure = null) {
        this.scanning = false;
        this.finishedAt = at;
        this.failure = failure;
    }

    get checksDone() {
        return this.groups.size;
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
        return this._choices.get(finding.id) ?? mayBePreselected(finding);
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

const minutes = seconds => Math.floor(seconds / 60);

/** The line under the overview saying how fresh the advice is. */
export function checkedText(advice, now) {
    if (advice.scanning)
        return `Checking… ${advice.checksDone} of ${CHECKS.length}`;
    if (advice.finishedAt === null)
        return 'Not checked yet';
    const ago = minutes(now - advice.finishedAt);
    if (ago < 1)
        return 'Checked just now';
    return ago === 1 ? 'Checked a minute ago' : `Checked ${ago} minutes ago`;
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
