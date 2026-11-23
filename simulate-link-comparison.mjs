import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { compareLinks } from './link-comparison.js';

const { values } = parseArgs({ options: {
  input: { type: 'string' }, output: { type: 'string' }, scenarios: { type: 'boolean' },
  seeds: { type: 'string', default: '8' }, seconds: { type: 'string', default: '180' }
} });
const file = values.input ? JSON.parse(await readFile(values.input, 'utf8')) : {};
const config = file.config ?? file;
const validation = { seeds: Number(values.seeds), seconds: Number(values.seconds) };
if (!Number.isInteger(validation.seeds) || validation.seeds < 1 || validation.seeds > 64 ||
    !Number.isInteger(validation.seconds) || validation.seconds < 1 || validation.seconds > 3600) {
  throw new Error('seeds must be 1–64 and seconds must be 1–3600.');
}
const result = compareLinks(config, validation);
const withSub = values => ({ ...result.config.radios, sub: { ...result.config.radios.sub, ...values } });
const cases = [
  ['domestic-30', { boats: 30 }],
  ['equal-eirp', { saveMode: 'equal' }],
  ['free-space', { model: 'free' }],
  ['two-ray-low-fade', { sigma: 2 }],
  ['two-ray-high-fade', { sigma: 6 }],
  ['waves-and-crew', { waveHeight: 1, body: 3, wavesDb: 2 }],
  ['busy-and-collisions', { lbtBusy: 10, collision: 2, coexistence: 2 }],
  ['front-reconnect', { frontReconnect: 120, frontOutage: 2 }],
  ['start', { layout: 'ilcaStart' }],
  ['downwind', { layout: 'ilcaDownwind' }],
  ['gate', { layout: 'ilcaLeeward' }],
  ['coach-gain-plus-3', { radios: withSub({ rxGain: result.config.radios.sub.rxGain + 3 }) }],
  ['coach-height-3m', { coachHeight: 3 }],
  ['short-packet-16b', { payload: 16 }],
  ['long-packet-48b', { payload: 48 }],
  ['wired-addon', { front: 'wired' }],
  ['ble-array-34-radios', { bleRadios: 34 }],
  ['ble-short-100m', { distance: 100, bleRadios: 1 }]
];

const compact = s => ({
  status: s.atRange.status, maximumMeters: s.range.meters, maximumHz: s.maxGoodput.hz,
  maximumGoodputKbps: s.maxGoodput.deliveredKbps, worst: s.atRange.worst, mean: s.atRange.mean,
  worstCourse: s.course.worst, singleMeters: s.singleRange.meters, singleMaxHz: s.singleMaxHz,
  singleBoatsAtDistance: s.singleBoatsAtDistance, phy: s.atRange.plan?.phy ?? null, channels: s.atRange.plan?.channels ?? null,
  worstBoat: s.atRange.worstBoat ?? null, plan: s.atRange.plan,
  validation: s.validation ? { worstSeed: s.validation.worstSeed, bestSeed: s.validation.bestSeed, worstPooled: s.validation.worstPooled,
    sequencesPerBoat: s.validation.observationsPerBoat, completeRounds: s.validation.completeRounds } : null,
  courseValidation: s.courseValidation ? { worstSeed: s.courseValidation.worstSeed, bestSeed: s.courseValidation.bestSeed,
    worstPooled: s.courseValidation.worstPooled, completeRounds: s.courseValidation.completeRounds } : null
});
result.createdAt = new Date().toISOString();
if (values.scenarios) {
  result.scenarios = Object.fromEntries(cases.map(([name, change]) => {
    const isFieldCase = ['domestic-30', 'waves-and-crew', 'busy-and-collisions', 'front-reconnect',
      'coach-gain-plus-3', 'coach-height-3m', 'ble-array-34-radios'].includes(name);
    const test = compareLinks({ ...result.config, ...change }, isFieldCase ? validation : undefined);
    return [name, { config: test.config, antennaSweep: test.antennaSweep, crossover: test.crossover,
      summaries: Object.fromEntries(Object.entries(test.summaries).map(([id, entry]) => [id, compact(entry)])) }];
  }));
}
const json = JSON.stringify(result, null, 2) + '\n';
if (values.output) await writeFile(values.output, json);
else process.stdout.write(json);
