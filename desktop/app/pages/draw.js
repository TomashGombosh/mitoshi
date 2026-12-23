// Draws the plain data core/tree.js makes. What is on the page already stays where
// it can, so the focus, the scrolling and what was typed survive an update.

const TAGS = new Set(['button', 'div', 'footer', 'form', 'h2', 'h3', 'header', 'img', 'input', 'label', 'li',
    'main', 'nav', 'option', 'p', 'progress', 'section', 'select', 'span', 'strong', 'ul']);
const ATTRIBUTES = new Set(['alt', 'aria-hidden', 'aria-label', 'autocomplete', 'class', 'disabled', 'max', 'name',
    'role', 'spellcheck', 'src', 'type', 'value']);

function make(part) {
    if (typeof part !== 'object')
        return document.createTextNode(String(part));
    const {tag, children, key, act, arg, checked, ...attributes} = part;
    if (!TAGS.has(tag))
        throw new Error(`Unexpected element: ${tag}`);
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (!ATTRIBUTES.has(name))
            throw new Error(`Unexpected attribute: ${name}`);
        if (value !== undefined && value !== null && value !== false)
            element.setAttribute(name, value === true ? '' : value);
    }
    // A control that does something else is another one: it must not take over the
    // focus, or holding Enter on Submit would go on to press Remove.
    element.dataset.key = JSON.stringify([key, act, arg]);
    if (act)
        element.dataset.act = JSON.stringify([act, arg]);
    element.append(...children.map(make));
    if (tag === 'input')
        element.checked = checked === true;
    if (tag === 'select')
        element.value = part.value;
    return element;
}

function update(old, fresh) {
    if (old.nodeType !== fresh.nodeType || old.nodeName !== fresh.nodeName || old.dataset?.key !== fresh.dataset?.key) {
        old.replaceWith(fresh);
        return;
    }
    if (old.nodeType === Node.TEXT_NODE) {
        if (old.data !== fresh.data)
            old.data = fresh.data;
        return;
    }
    const isField = old.nodeName === 'INPUT' && old.type !== 'checkbox';
    if (isField && old.getAttribute('value') !== fresh.getAttribute('value'))
        old.value = fresh.value;
    for (const {name} of [...old.attributes]) {
        if (!fresh.hasAttribute(name) && name !== 'tabindex')
            old.removeAttribute(name);
    }
    for (const {name, value} of fresh.attributes) {
        if (old.getAttribute(name) !== value)
            old.setAttribute(name, value);
    }
    updateChildren(old, [...fresh.childNodes]);
    if (old.nodeName === 'INPUT')
        old.checked = fresh.checked;
    if (old.nodeName === 'SELECT')
        old.value = fresh.value;
}

function updateChildren(parent, fresh) {
    const keyOf = node => node.dataset?.key ?? null;
    const isKeyed = node => keyOf(node) !== null && keyOf(node) !== '[null,null,null]';
    // A keyed part is found again wherever it moved to.
    const known = new Map([...parent.childNodes].filter(isKeyed).map(node => [keyOf(node), node]));
    fresh.forEach((node, index) => {
        const same = isKeyed(node) ? known.get(keyOf(node)) : null;
        const here = parent.childNodes[index];
        if (same && same !== here)
            parent.insertBefore(same, here ?? null);
        const old = parent.childNodes[index];
        if (old && (same || !isKeyed(old)))
            update(old, node);
        else
            parent.insertBefore(node, old ?? null);
    });
    while (parent.childNodes.length > fresh.length)
        parent.lastChild.remove();
}

/** @returns {boolean} whether another screen took the place of the last one */
export function draw(root, part) {
    const fresh = make(part);
    const old = root.firstElementChild;
    const isSame = old?.dataset.key === fresh.dataset.key;
    if (isSame)
        update(old, fresh);
    else
        root.replaceChildren(fresh);
    return !isSame;
}
