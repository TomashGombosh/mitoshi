import {podmanTool} from '../../extension/engine/adapters/podman.js';
import {clean} from '../../extension/engine/app/clean.js';
import {imageCleaner} from '../../extension/engine/cleaners/images.js';
import {volumeCleaner} from '../../extension/engine/cleaners/volumes.js';
import {fakePodman, withFolder, write} from '../fixture.js';
import {assertEqual, test} from '../harness.js';

const image = (Id, Names, Containers = 0) => ({Id, Names, Containers});
const usage = (RawSize, RawReclaimable) => [{Type: 'Images', RawSize, RawReclaimable}];

function withPodman(use) {
    return withFolder(async root => {
        const fake = fakePodman(`${root}/bin`);
        const podman = podmanTool(fake.program);
        await use({root, fake, images: imageCleaner({podman}), volumes: volumeCleaner({podman})});
    });
}

// One image in a container, one with two names, one with none.
function addImages(fake) {
    const twice = image('b'.repeat(64), ['quay.io/team/app:2', 'docker.io/library/app:1']);
    fake.set('images.json', [image('a'.repeat(64), ['docker.io/library/db:1'], 1), twice, twice,
        image('c'.repeat(64), undefined)]);
    fake.set('df.json', usage(900, 600));
    fake.set('df-after.json', usage(300, 0));
}

test('without Podman nothing is offered', () => {
    const podman = podmanTool(null);

    assertEqual(imageCleaner({podman}).scan(), {findings: [], errors: []});
    assertEqual(volumeCleaner({podman}).scan(), {findings: [], errors: []});
});

test('unused images are one item, each counted once', () => withPodman(({fake, images}) => {
    addImages(fake);
    const [finding] = images.scan().findings;

    assertEqual([finding.label, finding.kind, finding.sizeBytes], ['Unused Podman images (2)', 'rebuildable', 600]);
    assertEqual(finding.details.images, ['docker.io/library/app:1', 'c'.repeat(12)]);
}));

test('an image that exists only here makes the item permanent', () => withPodman(({fake, images}) => {
    addImages(fake);
    fake.set('images.json', [image('d'.repeat(64), ['localhost/snapshot:latest'])]);

    assertEqual(images.scan().findings[0].kind, 'permanent');
}));

test('images are removed by every name and never forced', () => withPodman(async ({fake, images}) => {
    addImages(fake);
    const {id} = images.scan().findings[0];

    const report = await clean([images], [id]);

    assertEqual(report.removed, [{id, label: 'Unused Podman images (2)', freedBytes: 600}]);
    assertEqual(fake.calls().filter(call => call.startsWith('rmi')),
        [`rmi -- docker.io/library/app:1 quay.io/team/app:2 ${'c'.repeat(64)}`]);
}));

test('what Podman refuses is reported, with the space it did free', () => withPodman(async ({fake, images}) => {
    addImages(fake);
    const {id} = images.scan().findings[0];
    fake.set('df-after.json', usage(800, 500));
    fake.set('refusal', 'Error: image is in use by a container\n');

    const report = await clean([images], [id]);

    assertEqual(report.removed, []);
    assertEqual(report.skipped[0].reason, 'Error: image is in use by a container');
    assertEqual(report.freedBytes, 100);
}));

test('a change in the unused images stops the removal', () => withPodman(({fake, images}) => {
    addImages(fake);
    const [finding] = images.scan().findings;
    fake.set('images.json', [image('e'.repeat(64), ['docker.io/library/new:1'])]);

    assertEqual(images.remove(finding), {removed: false, reason: 'changed since it was checked'});
    assertEqual(fake.calls().some(call => call.startsWith('rmi')), false);
}));

function addVolumes(root, fake) {
    const volumes = ['data', 'f'.repeat(64)].map(Name => {
        const Mountpoint = `${root}/volumes/${Name}/_data`;
        write(`${Mountpoint}/file`, 'x');
        return {Name, Mountpoint, CreatedAt: '2026-01-01T00:00:00Z'};
    });
    fake.set('volumes.json', volumes);
    return volumes;
}

test('each unused volume is a permanent item of its own', () => withPodman(({root, fake, volumes}) => {
    addVolumes(root, fake);
    const {findings} = volumes.scan();

    assertEqual(findings.map(finding => [finding.label, finding.kind]), [
        ['Podman volume: data', 'permanent'],
        [`Podman volume: ${'f'.repeat(12)} (unnamed)`, 'permanent'],
    ]);
    assertEqual(findings[0].sizeBytes > 0, true);
}));

test('a ticked volume is removed by name, and only that one', () => withPodman(async ({root, fake, volumes}) => {
    addVolumes(root, fake);
    const {id} = volumes.scan().findings[0];

    const report = await clean([volumes], [id]);

    assertEqual(report.removed.length, 1);
    assertEqual(fake.calls().filter(call => call.startsWith('volume rm')), ['volume rm -- data']);
}));

test('a volume written to or taken into use since the scan is kept', () => withPodman(({root, fake, volumes}) => {
    const [data] = addVolumes(root, fake);
    const [finding] = volumes.scan().findings;

    write(`${data.Mountpoint}/more`, 'x'.repeat(100000));
    assertEqual(volumes.remove(finding), {removed: false, reason: 'changed since it was checked'});

    fake.set('volumes.json', []);
    assertEqual(volumes.remove(finding), {removed: false, reason: 'in use or already removed'});
    assertEqual(fake.calls().some(call => call.startsWith('volume rm')), false);
}));
