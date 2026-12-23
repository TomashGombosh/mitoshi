import {Kind} from '../../../extension/engine/domain/finding.js';
import {asksPassword, checkedText, overviewCopy, riskOf, RISKS, selectable, sentence, toneOf}
    from '../../../extension/panel/advice.js';
import {fronts, poses} from '../../../extension/wolf/motion.js';
import {percent, size} from './size.js';
import {button, el, row, text} from './tree.js';

const PROGRAMS_SHOWN = 3;

// Beside each risk's name, where GNOME shows one of its own icons.
const SYMBOLS = {safe: '✓', rebuild: '↻', permanent: '!', manual: '↗'};

/** The wolf in a pose, still and small, from the pictures the desktop wolf uses. */
function portrait(pose) {
    const parts = Object.hasOwn(poses, pose)
        ? ['base', 'ear-left', 'ear-right', 'eyes-open', ...fronts.includes(pose) ? ['front'] : []]
            .map(part => `mitoshi-${pose}-${part}`)
        : [`mitoshi-${pose}`];
    return el('div', {class: 'portrait', key: pose},
        parts.map(part => el('img', {src: `/extension/wolf/${part}.png`, alt: ''})));
}

const heading = (title, copy, pose = null) => el('header', {class: 'hero'},
    pose && portrait(pose),
    el('div', {}, el('h2', {}, title), text(copy)));

const labelled = (name, value) => row(el('span', {class: 'name'}, name), el('span', {class: 'value'}, value));

// ----- Overview -----

function meter({mood, measured}, name, reason, value, description) {
    // The processor needs two readings to measure.
    const words = description ?? (measured ? 'Unknown' : 'Measuring…');
    return el('div', {class: 'meter'},
        labelled(name, words),
        el('progress', {
            class: value === null ? 'unknown' : toneOf(mood, reason),
            max: '1',
            value: String(value === null ? 0 : value / 100),
            'aria-label': `${name} ${description ?? 'unknown'}`,
        }));
}

function meters(state) {
    const {cpu = null, memory = null, memoryAvailable, disk = null} = state.reading ?? {};
    const used = memory && memory.totalBytes - memory.availableBytes;
    return el('section', {class: 'card'},
        meter(state, 'Processor', 'cpu', cpu, cpu === null ? null : percent(cpu)),
        meter(state, 'Memory', 'memory', memory && 100 - memoryAvailable,
            memory && `${size(used)} of ${size(memory.totalBytes)}`),
        meter(state, 'Disk', 'disk', disk && disk.usedPercent,
            disk && `${size(disk.usedBytes)} of ${size(disk.usedBytes + disk.freeBytes)}`));
}

function programs({programs: {state, cpu, memory}}) {
    const list = (title, entries, value) => {
        const lines = (entries ?? []).slice(0, PROGRAMS_SHOWN).map(entry => labelled(entry.name, value(entry)));
        const instead = {measuring: 'Measuring…', measured: 'None', unreadable: 'Programs could not be read'}[state];
        return [el('h3', {}, title), lines.length > 0 ? lines : text(instead)];
    };
    return el('section', {class: 'card'},
        list('Using the most processor', cpu, entry => percent(entry.percent)),
        list('Using the most memory', memory, entry => size(entry.bytes)));
}

const folderHint = () => row(
    text('Choose your project folders to check worktrees and build folders.'),
    button('Choose folders', 'preferences'));

function overview(state) {
    const {advice, mood, reading, now} = state;
    const {title, sentence: copy} = overviewCopy({
        mood,
        advice,
        diskFree: reading?.disk ? size(reading.disk.freeBytes) : null,
        size,
    });
    return [
        heading(title, copy, mood.pose),
        meters(state),
        programs(state),
        advice.needsFolders && folderHint(),
        el('footer', {}, text(checkedText(advice, now), 'muted'), button('Review advice', 'review', {kind: 'primary'})),
    ];
}

// ----- Advice -----

function explanation(id, box) {
    if (box === null)
        return null;
    const {state, message, request} = box;
    const note = (...children) => el('div', {class: 'note', role: 'status'}, ...children);
    switch (state) {
    case 'preview':
        return note(
            text(`What will be sent to ${request.provider} · Check for private names. Your API key is used for authentication.`),
            text(request.body, 'files'),
            row(button('Cancel', 'explain', {arg: id}), button('Send', 'send', {arg: id, kind: 'primary'})));
    case 'asking':
        return note(text('Asking for an explanation…'), row(button('Cancel', 'explain', {arg: id})));
    case 'answer':
        return note(text(message));
    default:
        return note(text(message), row(button('Preferences', 'preferences')));
    }
}

function adviceItem(finding, check, {advice, explanationOf}) {
    const {id, label, effect, blockers, details} = finding;
    const risk = riskOf(finding, check);
    const name = selectable(finding)
        ? el('label', {class: 'name'},
            el('input', {type: 'checkbox', act: 'tick', arg: id, checked: advice.isSelected(finding)}), label)
        : el('span', {class: 'name'}, label);
    return el('li', {key: id},
        row(name, el('span', {class: 'value'}, size(finding.sizeBytes))),
        text(effect, 'muted'),
        blockers.length > 0 && text(`Locked · ${blockers.join(', ')}`, 'locked'),
        details?.untouched && text('No commit or change for 30 days or more', 'muted'),
        details?.needsPassword && blockers.length === 0 && text('Asks for your password', 'muted'),
        row(
            el('span', {class: `tag ${risk}`}, el('span', {'aria-hidden': 'true'}, SYMBOLS[risk]), ` ${RISKS[risk].label}`),
            risk === 'manual' && details?.path && button('Open folder', 'openFolder', {arg: id, label: `Open folder ${label}`}),
            button('Explain', 'explain', {arg: id, label: `Explain ${label}`})),
        explanation(id, explanationOf(id)));
}

function adviceList(state) {
    const {advice} = state;
    return el('div', {class: 'list', key: 'list'},
        advice.sections.map(({check, title, findings}) => {
            const total = findings.filter(selectable).reduce((sum, finding) => sum + finding.sizeBytes, 0);
            return el('section', {key: check},
                el('h3', {}, total > 0 ? `${title} · ${size(total)} can be freed` : title),
                el('ul', {}, findings.map(finding => adviceItem(finding, check, state))));
        }),
        advice.problems.map(({cleaner, message}) => text(`Couldn’t fully check ${cleaner}: ${message}`, 'problem')),
        advice.scanning && advice.findings.length === 0 && text('Looking for files you can clean…', 'muted'));
}

function adviceScreen(state) {
    const {advice, now} = state;
    const back = button('Back', 'back');
    if (advice.failure !== null) {
        return [
            heading('Couldn’t check for files to clean', `${sentence(advice.failure)} No files were changed.`, 'watch'),
            el('footer', {}, back, button('Try again', 'check', {kind: 'primary'})),
        ];
    }
    if (advice.empty) {
        return [
            heading('Nothing to clean', 'Your project folders are tidy. Check again after your next build.', 'rest'),
            el('footer', {}, back),
        ];
    }
    const start = advice.preselect ? 'Permanent items start unchecked.' : 'Every item starts unchecked.';
    const count = advice.selection.length;
    return [
        row(el('div', {}, el('h2', {}, 'Review cleanup'), text(advice.scanning ? checkedText(advice, now) : start, 'muted')),
            button('Check again', 'check', {disabled: advice.scanning})),
        advice.needsFolders && folderHint(),
        adviceList(state),
        el('footer', {}, back,
            el('strong', {role: 'status'}, count === 0 ? 'Nothing selected' : `${size(advice.selectedBytes)} selected`),
            button('Submit', 'submit', {kind: 'primary', disabled: count === 0})),
    ];
}

// ----- Confirmation, cleaning and the result -----

function confirmScreen({confirmation: {number, items, bytes}}) {
    const permanent = items.some(finding => finding.kind === Kind.PERMANENT);
    return [
        el('h2', {}, 'Confirm removal'),
        text('Only the items below will be removed. Each is checked again first.'),
        el('ul', {class: 'list'}, items.map(({id, label, sizeBytes, effect, details}) => {
            const ignored = details?.ignored ?? [];
            return el('li', {key: id},
                labelled(label, size(sizeBytes)),
                text(effect, 'muted'),
                ignored.length > 0 && [
                    text('Ignored files and folders that go with it:', 'name'),
                    text(ignored.join('\n'), 'files'),
                ]);
        })),
        permanent && el('div', {class: 'note'},
            text('Permanent removal', 'warning'),
            text('Items marked permanent cannot be brought back, by Git or by Mitoshi.')),
        asksPassword(items) && text('System files need an administrator’s password. It is asked for once.'),
        el('footer', {}, button('Back', 'back'),
            button(`Remove ${size(bytes)}`, 'remove', {arg: number, kind: permanent ? 'danger' : 'primary'})),
    ];
}

const cleaningScreen = ({cleaning}) => [
    heading('Cleaning', cleaning.asksPassword
        ? 'Each item is checked again just before it is removed. Give your password when asked.'
        : 'Each item is checked again just before it is removed.', 'patrol'),
    el('section', {class: 'card', role: 'status'},
        text(cleaning.status),
        el('progress', {class: 'normal', max: '1', value: String(cleaning.fraction), 'aria-label': 'Cleaning'})),
];

function resultScreen({result: {result, failure}}) {
    const done = el('footer', {}, button('Done', 'done', {kind: 'primary'}));
    if (failure || !result) {
        return [
            heading('Cleaning stopped', `${sentence(failure ?? 'The engine stopped')} ` +
                'Some items may have been removed. Check again to see what is left.', 'watch'),
            done,
        ];
    }
    const {removed, skipped, errors, freedBytes} = result;
    return [
        heading(removed.length > 0 ? `${size(freedBytes)} freed` : 'Nothing was removed', 'Cleanup finished.', 'play'),
        el('ul', {class: 'list'},
            removed.map(item => el('li', {}, labelled(item.label, size(item.freedBytes ?? 0)))),
            skipped.map(item => el('li', {},
                labelled(item.label ?? 'An item', 'Skipped'),
                text(item.freedBytes > 0
                    ? `${sentence(item.reason)} ${size(item.freedBytes)} was freed before it stopped.`
                    : sentence(item.reason), 'muted')))),
        errors.map(({cleaner, message}) => text(`Couldn’t check ${cleaner} again: ${message}`, 'problem')),
        done,
    ];
}

const SCREENS = {
    overview, advice: adviceScreen, confirm: confirmScreen, cleaning: cleaningScreen, result: resultScreen,
};

/**
 * What the panel shows, screen by screen as in the extension's ui/panel.js, and in its
 * words. The tray icon's menu is below every screen, as in GNOME: not everyone can
 * press the icon with the other button.
 */
export const panelView = state => el('div', {key: state.screen},
    el('main', {}, SCREENS[state.screen](state)),
    el('nav', {}, button('Menu', 'menu')));
