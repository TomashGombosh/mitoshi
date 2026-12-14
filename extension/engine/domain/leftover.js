// Folders that a tool can make again. Each needs a project file beside it,
// because a folder's name alone does not say what made it.
const BUILD_TOOLS = ['build.gradle', 'build.gradle.kts'];
const MARKERS = {
    'node_modules': ['package.json'],
    'build': [...BUILD_TOOLS, 'package.json'],
    'dist': ['package.json'],
    'target': ['Cargo.toml', 'pom.xml'],
    '.cxx': BUILD_TOOLS,
};

export const LEFTOVER_NAMES = Object.freeze(Object.keys(MARKERS));

function restoreDependencies(siblings) {
    if (siblings.includes('pnpm-lock.yaml'))
        return 'pnpm install';
    if (siblings.includes('yarn.lock'))
        return 'yarn install';
    return siblings.includes('package-lock.json') ? 'npm ci' : 'npm install';
}

/**
 * How to get a folder back, or null when it is not a known leftover.
 *
 * @param {string} name the folder's name
 * @param {string} parent the name of the folder holding it
 * @param {string[]} siblings the names beside it
 */
export function restoreHint(name, parent, siblings) {
    if (name === 'providers' && parent === '.terraform')
        return 'terraform init';
    if (!Object.hasOwn(MARKERS, name) || !MARKERS[name].some(marker => siblings.includes(marker)))
        return null;
    return name === 'node_modules' ? restoreDependencies(siblings) : 'build the project again';
}

/**
 * @param {{containsCheckout: boolean, inUse: boolean, recentlyChanged: boolean}} facts
 * @returns {string[]} why the folder must not be removed
 */
export function leftoverBlockers(facts) {
    const blockers = [];
    if (facts.containsCheckout)
        blockers.push('contains another Git checkout');
    if (facts.inUse)
        blockers.push('in use');
    if (facts.recentlyChanged)
        blockers.push('project changed recently');
    return blockers;
}
