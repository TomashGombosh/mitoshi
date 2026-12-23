import {draw} from './draw.js';

const {act, follow} = window.mitoshi;
const root = document.getElementById('page');

const dark = matchMedia('(prefers-color-scheme: dark)');
const showTheme = () => document.documentElement.classList.toggle('dark', dark.matches);
dark.addEventListener('change', showTheme);
showTheme();

function ask(element, more) {
    const [name, arg] = JSON.parse(element.dataset.act);
    act(name, more ? more(arg) : arg);
}

root.addEventListener('click', event => {
    const button = event.target.closest('button[data-act]');
    // The second click of a double click would land on what the first one brought up,
    // such as Remove where Submit was.
    if (button && event.detail <= 1)
        ask(button);
});
root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.repeat)
        event.preventDefault();
});
root.addEventListener('change', event => {
    const {target} = event;
    if (!target.dataset.act)
        return;
    if (target.type === 'checkbox')
        ask(target, id => ({id, on: target.checked}));
    else
        ask(target, () => target.value);
});
root.addEventListener('submit', event => {
    event.preventDefault();
    ask(event.target, () => Object.fromEntries(new FormData(event.target)));
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape')
        act('close');
});

const height = () => Math.ceil(root.getBoundingClientRect().height);

follow(part => {
    if (draw(root, part)) {
        // Another screen: read from its title on, and not from where the last one was left.
        const title = root.querySelector('h2');
        title?.setAttribute('tabindex', '-1');
        title?.focus({preventScroll: true});
    }
    act('drawn', height());
});
// The panel's window is as high as what it shows.
new ResizeObserver(() => act('fit', height())).observe(root);
