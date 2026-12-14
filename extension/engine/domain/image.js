/**
 * Whether an image exists only under local names, so no registry can give it
 * back. One without any name is an ordinary leftover.
 *
 * @param {{names: string[]}} image
 */
export function madeOnThisComputer({names}) {
    return names.length > 0 && names.every(name => name.startsWith('localhost/'));
}
