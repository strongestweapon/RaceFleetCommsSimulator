import { compareRanks, createFastEvaluator, loraAirtime, normalize, parameterValues, rankResult } from './engine.js';
import { ILCA_LAYOUTS } from './ilca-course.js';

const reference = {
  lora: { channels: 4, sf: 7, bw: 250 },
  ble: { relays: 15, ttl: 3, repeats: 1, scan: 100 },
};
const screeningOffsets = [0, 104729];
const holdoutOffsets = [32452843, 49979687];
const reportTimings = {
  standard: ['default', 'synchronized'],
  all: ['default', 'synchronized', 'grouped'],
  distributed: ['default'],
};

export function planRadioValidation(target, input, limits = {}, options = {}) {
  const lora = target === 'lora';
  const base = normalize({ ...input, ...(lora && { mac: 'tdma' }), hz: 1, duration: 1, deadline: 1 });
  const maxWave = normalize({ waveHeight: options.maxWave ?? 2 }).waveHeight;
  const waveHeights = [...new Set([0, maxWave / 2, maxWave])];
  const timings = [...(reportTimings[options.timing] ?? reportTimings.standard)];
  const seeds = offsets => offsets.map(offset => (base.seed + offset) >>> 0);
  const screeningSeeds = seeds(screeningOffsets), holdoutSeeds = seeds(holdoutOffsets);
  const cases = seeds => waveHeights.flatMap(waveHeight => ILCA_LAYOUTS.flatMap(layout =>
    timings.flatMap(reportTiming => seeds.map(seed => ({ layout, waveHeight, reportTiming, seed })))));

  const guardMs = lora ? 3 * base.jitter : undefined;
  const preferred = reference[target];
  const axes = Object.keys(preferred);
  const combinations = axes.reduce((partial, key) =>
    partial.flatMap(config => parameterValues(key, limits[key]).map(value => ({ ...config, [key]: value }))), [{}]);
  const candidates = [];
  for (const settings of combinations) {
    const config = { ...base, ...settings };
    if (!lora) {
      candidates.push({ config, settings });
      continue;
    }
    const slotMs = 1000 / Math.ceil(base.boats / settings.channels);
    const airtimeMs = loraAirtime(config) * 1000;
    if (airtimeMs + guardMs <= slotMs + 1e-9) candidates.push({ config, settings, slotMs, airtimeMs });
  }
  const differences = ({config}) => axes.filter(key => config[key] !== preferred[key]).length;
  candidates.sort((a, b) => differences(a) - differences(b) ||
    (lora ? b.slotMs - a.slotMs || a.airtimeMs - b.airtimeMs : 0));
  const profile = { layouts: [...ILCA_LAYOUTS], waveHeights, timings, screeningSeeds, holdoutSeeds };
  return { target, base, total: combinations.length, candidates, guardMs, profile, screen: cases(screeningSeeds), holdout: cases(holdoutSeeds) };
}

export function createRadioValidation(plan, evaluate = createFastEvaluator(plan.target)) {
  const status = {
    total: plan.total, eligible: plan.candidates.length, checked: 0, shortlisted: 0, rechecked: 0,
    passed: 0, trials: 0, excluded: 0, phase: 'screen',
    screenCases: plan.screen.length, holdoutCases: plan.holdout.length,
    profile: plan.profile, firstFailure: null,
  };
  let best = null;

  function* checkCases(candidate, cases, metrics) {
    for (const scenario of cases) {
      const config = { ...candidate.config, ...scenario };
      const result = evaluate(config);
      const rank = rankResult(result, plan.target);
      status.trials++;
      if (!rank?.feasible) {
        if (!rank) status.excluded++;
        if (!status.firstFailure) {
          const report = result[plan.target];
          status.firstFailure = {
            ...scenario, settings: candidate.settings,
            received: report.fleet.rounds[0].received, boats: config.boats, capped: !rank,
            counts: report.diagnostics?.counts,
          };
        }
        return false;
      }
      if (!metrics.rank || compareRanks(rank, metrics.rank) > 0) {
        metrics.config = config;
        metrics.rank = rank;
      }
      metrics.maxGap = Math.max(metrics.maxGap, rank.gap);
      metrics.maxP95 = Math.max(metrics.maxP95, rank.latency95 ?? 0);
      yield;
    }
    return true;
  }

  function* run() {
    const shortlist = [];
    for (const candidate of plan.candidates) {
      const metrics = { maxGap: 0, maxP95: 0 };
      const pass = yield* checkCases(candidate, plan.screen, metrics);
      status.checked++;
      if (pass) {
        shortlist.push({ candidate, metrics });
        status.shortlisted++;
      }
      yield;
    }
    status.phase = 'holdout';
    for (const { candidate, metrics } of shortlist) {
      const pass = yield* checkCases(candidate, plan.holdout, metrics);
      status.rechecked++;
      if (pass) {
        status.passed++;
        const { config, rank, maxGap, maxP95 } = metrics;
        if (!best || maxP95 < best.maxP95 - 1e-9 || Math.abs(maxP95 - best.maxP95) <= 1e-9 && maxGap < best.maxGap - 1e-9) {
          best = { candidate, config, rank, maxGap, maxP95, iteration: status.trials };
        }
      }
      yield;
    }
    status.phase = 'complete';
  }

  function snapshot(stopped) {
    if (!best) return null;
    const { candidate, config, rank, maxGap, maxP95, iteration } = best;
    const validation = {
      kind: 'common-scenarios-v1',
      stopped,
      profile: plan.profile,
      screen: { pass: plan.screen.length, total: plan.screen.length },
      heldOut: { pass: plan.holdout.length, total: plan.holdout.length },
      combinations: { total: status.total, eligible: status.eligible, checked: status.checked, passed: status.passed },
      ...(plan.target === 'lora' && { slotMs: candidate.slotMs, airtimeMs: candidate.airtimeMs, guardMs: plan.guardMs }),
      maxGap, maxP95,
    };
    return { config, rank, iteration, validation };
  }

  return { status, tasks: run(), snapshot };
}
