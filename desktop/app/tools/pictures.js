// Just enough of SVG, PNG, ICO and ICNS to make the app's icons from assets/, so
// that they are never drawn twice and no picture library is needed.
import {crc32, deflateSync, inflateSync} from 'node:zlib';

const SAMPLES = 8;

/** The corners of each closed shape in a path of straight lines, as the icons in assets/top-bar are. */
export function shapesIn(path) {
    const shapes = [];
    let x = 0;
    let y = 0;
    for (const [, command, rest] of path.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
        const numbers = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
        const shape = shapes.at(-1);
        switch (command) {
        case 'M':
        case 'L':
            if (command === 'M')
                shapes.push([]);
            for (let index = 0; index < numbers.length; index += 2) {
                [x, y] = numbers.slice(index, index + 2);
                shapes.at(-1).push([x, y]);
            }
            break;
        case 'H':
            numbers.forEach(next => shape.push([x = next, y]));
            break;
        case 'V':
            numbers.forEach(next => shape.push([x, y = next]));
            break;
        case 'Z':
            [x, y] = shape[0];
            break;
        default:
            throw new Error(`Only straight lines can be drawn, not ${command}`);
        }
    }
    return shapes;
}

// Inside is where a line to the left crosses an odd number of edges.
function isInside(shapes, x, y) {
    let inside = false;
    for (const shape of shapes) {
        shape.forEach(([x1, y1], index) => {
            const [x2, y2] = shape[(index + 1) % shape.length];
            if (y1 > y !== y2 > y && x > x1 + (y - y1) / (y2 - y1) * (x2 - x1))
                inside = !inside;
        });
    }
    return inside;
}

/** Draws shapes on a grid of `grid` units in one colour, on nothing. */
export function drawShapes(shapes, {grid, size, colour}) {
    const pixels = Buffer.alloc(size * size * 4);
    const unit = grid / size;
    for (let index = 0; index < size * size; index++) {
        let covered = 0;
        for (let sample = 0; sample < SAMPLES * SAMPLES; sample++) {
            const x = index % size + (sample % SAMPLES + 0.5) / SAMPLES;
            const y = Math.floor(index / size) + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES;
            covered += isInside(shapes, x * unit, y * unit);
        }
        pixels.set([...colour, Math.round(255 * covered / SAMPLES ** 2)], index * 4);
    }
    return {size, pixels};
}

/** Half as wide and high, each pixel the average of four. A clear pixel adds no colour. */
export function halve({size, pixels}) {
    const half = {size: size / 2, pixels: Buffer.alloc(size * size)};
    for (let index = 0; index < half.size ** 2; index++) {
        const corner = (Math.floor(index / half.size) * size + index % half.size) * 2;
        const four = [corner, corner + 1, corner + size, corner + size + 1].map(at => pixels.subarray(at * 4, at * 4 + 4));
        const alpha = four.reduce((sum, pixel) => sum + pixel[3], 0);
        const mean = channel => alpha && Math.round(four.reduce((sum, pixel) => sum + pixel[channel] * pixel[3], 0) / alpha);
        half.pixels.set([mean(0), mean(1), mean(2), Math.round(alpha / 4)], index * 4);
    }
    return half;
}

function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
}

const PNG_START = Buffer.from('89504e470d0a1a0a', 'hex');

export function toPng({size, pixels}) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header.set([8, 6, 0, 0, 0], 8);
    const lines = Array.from({length: size}, (_, y) =>
        Buffer.concat([Buffer.from([0]), pixels.subarray(y * size * 4, (y + 1) * size * 4)]));
    return Buffer.concat([PNG_START, chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(lines))),
        chunk('IEND', Buffer.alloc(0))]);
}

// How PNG guesses a byte from the ones to the left, above, and above to the left.
const GUESSES = [
    () => 0,
    left => left,
    (_left, above) => above,
    (left, above) => (left + above) >> 1,
    (left, above, corner) => {
        const [toLeft, toAbove, toCorner] = [above - corner, left - corner, left + above - 2 * corner].map(Math.abs);
        return toLeft <= toAbove && toLeft <= toCorner ? left : toAbove <= toCorner ? above : corner;
    },
];

/** Reads a square picture with 8 bits each for red, green, blue and alpha. */
export function fromPng(file) {
    const parts = [];
    let header = null;
    for (let at = PNG_START.length; at < file.length;) {
        const length = file.readUInt32BE(at);
        const type = file.toString('latin1', at + 4, at + 8);
        const data = file.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR')
            header = data;
        else if (type === 'IDAT')
            parts.push(data);
        at += length + 12;
    }
    const size = header.readUInt32BE(0);
    if (size !== header.readUInt32BE(4) || header.toString('hex', 8) !== '0806000000')
        throw new Error('Only a square RGBA picture can be read');
    const lines = inflateSync(Buffer.concat(parts));
    const width = size * 4;
    const pixels = Buffer.alloc(size * width);
    for (let y = 0; y < size; y++) {
        const guess = GUESSES[lines[y * (width + 1)]];
        for (let x = 0; x < width; x++) {
            const at = y * width + x;
            const left = x >= 4 ? pixels[at - 4] : 0;
            const above = y > 0 ? pixels[at - width] : 0;
            const corner = x >= 4 && y > 0 ? pixels[at - width - 4] : 0;
            pixels[at] = lines[y * (width + 1) + 1 + x] + guess(left, above, corner);
        }
    }
    return {size, pixels};
}

/** A Windows icon with one picture for each size, at most 256. */
export function toIco(pictures) {
    const files = pictures.map(toPng);
    const header = Buffer.alloc(6 + 16 * files.length);
    header.set([0, 0, 1, 0, files.length, 0]);
    let start = header.length;
    files.forEach((file, index) => {
        const at = 6 + 16 * index;
        // 256 is written as 0.
        header.set([pictures[index].size % 256, pictures[index].size % 256, 0, 0, 1, 0, 32, 0], at);
        header.writeUInt32LE(file.length, at + 8);
        header.writeUInt32LE(start, at + 12);
        start += file.length;
    });
    return Buffer.concat([header, ...files]);
}

// One of the four colour channels, as macOS packs it: a byte below 128 says how many
// bytes follow as they are, less one; any other, how often the next one repeats, plus 125.
function packed(values) {
    const out = [];
    for (let at = 0; at < values.length;) {
        let run = 1;
        while (run < 130 && values[at + run] === values[at])
            run++;
        if (run >= 3) {
            out.push(run + 125, values[at]);
            at += run;
            continue;
        }
        const start = at;
        while (at < values.length && at - start < 128 &&
            !(values[at] === values[at + 1] && values[at] === values[at + 2]))
            at++;
        out.push(at - start - 1, ...values.slice(start, at));
    }
    return out;
}

// The two smallest sizes are not read as PNG.
function toArgb({size, pixels}) {
    const channel = offset => packed(Array.from({length: size * size}, (_, index) => pixels[index * 4 + offset]));
    return Buffer.from([...Buffer.from('ARGB', 'latin1'), ...[3, 0, 1, 2].flatMap(channel)]);
}

const ICNS_TYPES = {
    16: [['ic04', toArgb]],
    32: [['ic05', toArgb], ['ic11', toPng]],
    64: [['ic12', toPng]],
    128: [['ic07', toPng]],
    256: [['ic08', toPng], ['ic13', toPng]],
    512: [['ic09', toPng], ['ic14', toPng]],
};

/** A macOS icon with each picture in all the places its size is used. */
export function toIcns(pictures) {
    const entry = (type, data) => {
        const start = Buffer.alloc(8);
        start.write(type, 'latin1');
        start.writeUInt32BE(data.length + 8, 4);
        return Buffer.concat([start, data]);
    };
    return entry('icns', Buffer.concat(pictures.flatMap(picture => {
        if (!Object.hasOwn(ICNS_TYPES, picture.size))
            throw new Error(`A macOS icon has no place for a picture of ${picture.size} pixels`);
        return ICNS_TYPES[picture.size].map(([type, write]) => entry(type, write(picture)));
    })));
}
