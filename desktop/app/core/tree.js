/**
 * A part of a page as plain data. The pages only draw it, so what they say and
 * what can be pressed is decided, and tested, here. Text is only ever text.
 *
 * @param {string} tag
 * @param {object} props attributes, and: `act` and `arg`, what pressing or changing it
 *     asks for; `key`, set where another part in its place must not take over its focus
 * @param {...(object|string|null|false|Array)} children
 */
export const el = (tag, props = {}, ...children) =>
    ({tag, ...props, children: children.flat(Infinity).filter(child => child || child === 0)});

export const text = (value, kind = 'copy') => el('p', {class: kind}, value);

export const row = (...children) => el('div', {class: 'row'}, ...children);

/** @param {{arg?: any, kind?: 'primary'|'danger', disabled?: boolean, label?: string}} [options] */
export const button = (value, act, {arg, kind, disabled = false, label} = {}) =>
    el('button', {type: 'button', class: kind, act, arg, disabled, 'aria-label': label}, value);
