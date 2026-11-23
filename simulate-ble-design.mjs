import { writeFileSync } from 'node:fs';
import { DEFAULTS, MODEL_VERSION } from './engine.js';
import { createBleAutoDesign } from './ble-auto-design.js';
import { ILCA_LAYOUTS } from './ilca-course.js';
import { CHANNELS, frameBudget, simulateScheduledBle } from './scheduled-ble.js';

const rcOnly = process.argv.includes('--rc-only');
const outputPath = process.argv.slice(2).find(arg => arg !== '--rc-only');
const design = createBleAutoDesign(DEFAULTS, { rcOnly });
while (!design.tasks.next().done) {}
const { result, compact, profile, total, eligible, checked, trials, closest } = design.progress;
const scenario = { ...DEFAULTS, speed: profile.speed, layout: 'ilcaMark', waveHeight: 2, wavePeriod: 3, seed: profile.independentSeeds.at(-1) };
const direct = { sinks: ['rc'], relays: [], phy: 'S8', copies: 2, marginDb: 3, backhaulMs: 0 };
const directAtWindward = [3, 6].map(height => {
  const { received, failureDetails } = simulateScheduledBle(scenario, { ...direct, height }, { diagnose: true });
  return { height, received, example: failureDetails[0] };
});
function compareShortReport() {
  const payload = 16;
  const plan = { ...result.plan, relayPhys: { ...result.plan.relayPhys, west: 'S2' },
    relayCopies: Object.fromEntries(result.plan.relays.map(key => [key, 2])) };
  const seeds = [...profile.screeningSeeds, ...profile.independentSeeds, ...profile.auditSeeds];
  const cases = ILCA_LAYOUTS.flatMap(layout => profile.waveHeights.flatMap(waveHeight =>
    profile.wavePeriods.flatMap(wavePeriod => seeds.map(seed => ({
      ...result.base, layout, waveHeight, wavePeriod, seed, payload,
    })))));
  const budget = frameBudget(cases[0], plan);
  if (!budget.fits) return { payload, plan, budget };
  const trials = [null, ...CHANNELS].map(blockedChannel => {
    const rounds = cases.map(scenario => simulateScheduledBle(scenario, plan, { blockedChannel }));
    return { blockedChannel, total: rounds.length, passed: rounds.filter(round => round.pass).length,
      minReceived: Math.min(...rounds.map(round => round.received)),
      maxLatestMs: Math.max(...rounds.map(round => round.latestMs ?? 0)) };
  });
  return { payload, plan, budget, trials };
}
const shortReportComparison = rcOnly && result?.plan.relays.includes('west') ? compareShortReport() : undefined;
const report = { modelVersion: MODEL_VERSION, rcOnly, profile, total, eligible, checked, trials, result, compact, closest,
  windwardComparison: { scenario, directAtWindward }, shortReportComparison };
if (outputPath) writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
const { schedule, base, ...summary } = result ?? {};
console.log(JSON.stringify({ profile, total, eligible, checked, trials, result: result ? summary : null, closest: result ? undefined : closest }, null, 2));
