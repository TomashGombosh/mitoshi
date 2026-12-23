import {isWithin} from '../../../extension/engine/domain/paths.js';
import {shortenHome, WOLF_POSITIONS} from '../../../extension/engine/domain/settings.js';
import {SCHEDULE} from '../../../extension/monitor/schedule.js';
import {button, el, row, text} from './tree.js';

const CORNERS = {
    'bottom-right': 'Bottom right',
    'bottom-left': 'Bottom left',
    'top-right': 'Top right',
    'top-left': 'Top left',
};
const DROPPED = 'Placed by hand';

const unreadable = problem => `The settings file cannot be read: ${problem}`;

const group = (key, title, description, ...children) => el('section', {class: 'group', key},
    el('h2', {}, title), description && text(description, 'muted'), ...children);

const card = (...rows) => el('div', {class: 'card'}, ...rows);

const setting = (title, subtitle, control) => row(
    el('div', {}, el('span', {class: 'name'}, title), subtitle && text(subtitle, 'muted')), control);

const switchRow = (title, subtitle, props) => el('label', {class: 'row'},
    el('div', {}, el('span', {class: 'name'}, title), text(subtitle, 'muted')),
    el('input', {type: 'checkbox', role: 'switch', ...props}));

// ----- Folders -----

function folders({home, folders: {value, problem}, suggestions}) {
    if (problem !== null)
        return group('folders', 'Project folders', null, card(setting('The settings file cannot be read', problem)));

    const {projectFolders, ignore} = value;
    const chosen = list => value[list].map(path => el('div', {class: 'row', key: path},
        el('span', {class: 'name'}, shortenHome(path, home)),
        button('Remove', 'removeFolder', {arg: {list, path}, label: `Remove ${shortenHome(path, home)}`})));
    const add = (list, what) => button('Add folder…', 'addFolder', {arg: list, label: `Add ${what}…`});
    const open = suggestions.filter(({path}) => !isWithin(path, [...projectFolders, ...ignore]));
    return [
        group('folders', 'Project folders', 'Mitoshi looks for worktrees and build folders only inside these.',
            card(projectFolders.length === 0
                ? setting('No folders chosen yet', 'Add one, or pick a suggestion.') : chosen('projectFolders')),
            row(add('projectFolders', 'a project folder'))),
        open.length > 0 && group('suggested', 'Suggested', 'Folders that hold Git checkouts.',
            card(open.map(({path, checkouts}) => el('div', {class: 'row', key: path},
                el('div', {}, el('span', {class: 'name'}, shortenHome(path, home)),
                    text(`${checkouts} Git ${checkouts === 1 ? 'checkout' : 'checkouts'}`, 'muted')),
                button('Add', 'addSuggestion', {arg: path, label: `Add ${shortenHome(path, home)}`}))))),
        group('ignored', 'Ignored folders', 'Mitoshi leaves these alone.',
            ignore.length > 0 && card(chosen('ignore')),
            row(add('ignore', 'a folder to ignore'))),
    ];
}

// ----- Checking -----

function checking({switches, login}) {
    const onOff = (id, title, subtitle) => {
        const {value, problem} = switches[id];
        return card(switchRow(title, problem === null ? subtitle : unreadable(problem),
            {act: 'switch', arg: id, checked: value === true, disabled: problem !== null}));
    };
    return [
        group('background', 'Background checks',
            'Mitoshi also checks each time you open its panel. It never removes anything until you confirm.',
            onOff('backgroundScans', 'Check in the background',
                `Every ${SCHEDULE.everySeconds / 3600} hours while plugged in, at the lowest priority`)),
        group('github', 'Git worktrees', 'Every check asks, also in the background, if gh is installed and signed in.',
            onOff('askGitHub', 'Ask GitHub about merged pull requests',
                'Uses the gh command to recognise squash merges. When off, only merge commits count.')),
        group('review', 'Review', null,
            onOff('preselect', 'Tick items that can be made again',
                'Permanent items and items that ask for your password always start unticked.')),
        group('login', 'Starting', null, card(switchRow('Open Mitoshi at login',
            login.available ? 'Off unless you turn it on' : 'Only for the installed app',
            {act: 'login', checked: login.on, disabled: !login.available}))),
    ];
}

// ----- The wolf -----

function wolf({wolfPosition: {value, problem}}) {
    const isCorner = WOLF_POSITIONS.includes(value);
    const options = [
        ...WOLF_POSITIONS.map(position => el('option', {value: position}, CORNERS[position])),
        // From the same file used in GNOME, where he can be dragged. Only a corner can be chosen here.
        problem === null && !isCorner && el('option', {value: '', disabled: true}, DROPPED),
    ];
    return group('wolf', 'Place on the desktop',
        'Mitoshi sits on the main display and lets clicks through to what is behind him.',
        card(setting('Corner', problem === null ? null : unreadable(problem),
            el('select', {act: 'corner', value: isCorner ? value : '', disabled: problem !== null, 'aria-label': 'Corner'},
                options))));
}

// ----- Explain -----

function explain({explain: {value, problem, providers, provider, model, defaultModel, busy, form}}) {
    const description = 'Off by default. Review each request before sending. Names may be private and your provider ' +
        'may charge you.';
    if (problem !== null)
        return group('explain', 'AI explanations', description, card(setting('Cannot read settings', problem)));
    const field = (title, control) => el('label', {class: 'row'}, el('span', {class: 'name'}, title), control);
    return group('explain', 'AI explanations', description,
        el('form', {class: 'card', act: 'enable'},
            field('Provider', el('select', {name: 'provider', act: 'provider', value: provider, disabled: busy},
                providers.map(name => el('option', {value: name}, name)))),
            field(defaultModel ? `Chat model ID (try ${defaultModel})` : 'Model ID from your provider',
                el('input', {key: `model ${form}`, name: 'model', value: model, spellcheck: 'false', disabled: busy})),
            field('API key (blank uses saved key)',
                el('input', {key: `key ${form}`, name: 'key', type: 'password', autocomplete: 'off', disabled: busy})),
            row(el('span', {class: 'name', role: 'status'}, value ? `On · ${value.provider}` : 'Off'),
                button('Turn off', 'disable', {disabled: busy || !value}),
                el('button', {type: 'submit', class: 'primary', disabled: busy}, 'Save and enable')),
            row(button('Forget selected provider’s key', 'forget', {disabled: busy}))));
}

/** What the preferences show, in the words of the extension's prefs/. */
export const preferencesView = state => el('main', {key: 'preferences'},
    folders(state), checking(state), wolf(state), explain(state),
    state.notice && el('p', {class: 'notice', role: 'alert', key: String(state.notice.number)}, state.notice.message));
