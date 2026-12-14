// Checks what the GNOME Extensions website and our supported versions require.
import Gio from 'gi://Gio';
import System from 'system';

const SUPPORTED_SHELL_VERSIONS = ['46', '50'];

const file = Gio.File.new_for_uri(import.meta.url)
    .get_parent().get_parent().resolve_relative_path('extension/metadata.json');
const [, contents] = file.load_contents(null);
const metadata = JSON.parse(new TextDecoder().decode(contents));

const problems = [];
for (const field of ['uuid', 'name', 'description', 'url']) {
    if (typeof metadata[field] !== 'string' || metadata[field] === '')
        problems.push(`"${field}" must be a non-empty string`);
}
if (!/^[\w.-]+@[\w.-]+$/.test(metadata.uuid) || metadata.uuid?.endsWith('gnome.org'))
    problems.push('"uuid" must look like name@namespace, outside gnome.org');
if (JSON.stringify(metadata['shell-version']) !== JSON.stringify(SUPPORTED_SHELL_VERSIONS))
    problems.push(`"shell-version" must be ${JSON.stringify(SUPPORTED_SHELL_VERSIONS)}`);

problems.forEach(problem => printerr(`metadata.json: ${problem}`));
System.exit(problems.length > 0 ? 1 : 0);
