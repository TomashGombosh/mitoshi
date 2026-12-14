import {busiestPrograms, programName} from '../../extension/engine/domain/programs.js';
import {assertEqual, test} from '../harness.js';

const process = (name, ticks, memoryBytes = 0, start = 1) => ({name, ticks, memoryBytes, start});

test('a process is listed under its program file', () => {
    assertEqual([
        programName('/usr/lib/firefox/firefox', 'Isolated Web Co'),
        programName('/opt/google/chrome/chrome --type=renderer --lang=en', 'chrome'),
        programName('sshd: me@pts/0', 'sshd'),
        programName('-bash', 'bash'),
        programName('', 'kworker/0:1'),
        programName('postgres: checkpointer ', 'postgres'),
    ], ['firefox', 'chrome', 'sshd', 'bash', 'kworker/0:1', 'postgres']);
});

test('processes of one program count together, as a share of the whole computer', () => {
    const before = {total: 1000, processes: new Map([
        [1, process('firefox', 100)], [2, process('firefox', 50)], [3, process('code', 10)],
        [4, process('idle', 5)],
    ])};
    const after = {total: 1400, processes: new Map([
        [1, process('firefox', 140, 300)], [2, process('firefox', 70, 200)], [3, process('code', 90, 900)],
        [4, process('idle', 5, 0)],
    ])};

    assertEqual(busiestPrograms(before, after), {
        cpu: [{name: 'code', percent: 20, processes: 1}, {name: 'firefox', percent: 15, processes: 2}],
        memory: [{name: 'code', bytes: 900, processes: 1}, {name: 'firefox', bytes: 500, processes: 2}],
    });
});

test('a process number given to a new process does not count the old one', () => {
    const before = {total: 0, processes: new Map([[7, process('old', 500, 0, 10)]])};
    const after = {total: 100, processes: new Map([[7, process('new', 520, 0, 20)], [8, process('fresh', 30)]])};

    assertEqual(busiestPrograms(before, after).cpu, []);
});

test('at most five programs are listed for each', () => {
    const many = total => ({total, processes: new Map(
        [...'abcdefg'].map((name, index) => [index, process(name, total * (index + 1), index + 1)]))});

    const {cpu, memory} = busiestPrograms(many(100), many(200));

    assertEqual([cpu.map(entry => entry.name), memory.map(entry => entry.name)],
        [['g', 'f', 'e', 'd', 'c'], ['g', 'f', 'e', 'd', 'c']]);
});
