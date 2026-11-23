import { normalize } from './engine.js';
import { ILCA_LAYOUTS } from './ilca-course.js';
import { CHANNELS, frameBudget, nominalBleRange, receiverSites, simulateScheduledBle } from './scheduled-ble.js';

const topologies = [
  { sinks: ['rc'], relays: [] },
  { sinks: ['rc', 'mid', 'windward'], relays: [] },
  { sinks: ['rc', 'pin', 'mid', 'windward'], relays: [] },
  { sinks: ['rc', 'pin', 'west', 'east'], relays: ['windward'] },
  { sinks: ['rc', 'pin', 'west', 'east', 'windward'], relays: [] },
  { sinks: ['rc', 'pin', 'gate', 'west', 'east'], relays: ['windward'] },
  { sinks: ['rc', 'pin', 'gate', 'west', 'east', 'windward'], relays: [] },
  { sinks: ['rc', 'pin', 'gate', 'west', 'east', 'upperWest', 'upperEast', 'windward'], relays: [] },
];
const holdoutOffsets = [32452843, 49979687, 0x9e3779b9, 0x243f6a88, 0xb7e15162, 0xa4093822];
const auditOffsets = [0x94d049bb, 0x85ebca6b, 0x72174985, 0xcc9e2d51, 0xf39cc060, 0x106aa070, 0x5bd1e995, 0xd192e819];
const cacheLayouts = [
  ['windward', 'pin', 'west', 'east'],
  ['windward', 'pin', 'lowerMid', 'east'],
  ['windward', 'pin', 'west', 'lowerMid', 'east'],
];

function cachedRelayPlans(payload) {
  const regular = cacheLayouts.flatMap(relays => {
    const relayNext = { windward: 'east', ...(relays.includes('west') && { west: 'east' }) };
    const repetitions = [[], ['windward', 'east'], relays];
    const forwarding = [null, 'windward'].flatMap(coded => {
      const relayPhys = Object.fromEntries(relays.map(key => [key, key === coded ? 'S2' :
        ['pin', 'lowerMid'].includes(key) ? '2M' : '1M']));
      return repetitions.map(repeated => ({ relayPhys,
        relayCopies: Object.fromEntries(relays.map(key => [key, repeated.includes(key) ? 2 : 1])),
      }));
    });
    return [5, 6, 8].flatMap(height => [8, 20].flatMap(relayPower => forwarding.map(schedule => ({
      ...schedule, sinks: ['rc'], relays, relayNext, height, relayPower,
      phy: 'S8', copies: 2, marginDb: 3, backhaulMs: 0, sourceSlotStep: .25,
    }))));
  });
  const relays = cacheLayouts.at(-1);
  const diversity = [6, 8].flatMap(height => ['west', 'lowerMid'].map(singleBackup => ({
    sinks: ['rc'], relays, height, relayPower: 20, cacheDownstream: true,
    phy: 'S8', copies: 2, marginDb: 3, backhaulMs: 0, sourceSlotStep: .25,
    relayPhys: { windward: '1M', pin: '2M', west: '2M', lowerMid: '2M', east: '1M' },
    relayCopies: Object.fromEntries(relays.map(key => [key, key === singleBackup ? 1 : 2])),
  })));
  if (payload <= 16) {
    const shortReport = diversity.find(plan => plan.height === 8);
    diversity.push({ ...shortReport, relayPhys: { ...shortReport.relayPhys, west: 'S2' },
      relayCopies: Object.fromEntries(relays.map(key => [key, 2])),
    });
  }
  return [...regular, ...diversity];
}

function makeTrials(base, profile, seeds) {
  return ILCA_LAYOUTS.flatMap(layout => profile.waveHeights.flatMap(waveHeight =>
    profile.wavePeriods.flatMap(wavePeriod => seeds.map(seed => ({ ...base, layout, waveHeight, wavePeriod, seed })))));
}

export function createBleAutoDesign(input, { rcOnly = false } = {}, evaluate = simulateScheduledBle) {
  const base = normalize({ ...input, power: Math.min(8, input.power ?? 8), speed: input.speed || 5, hz: 1, duration: 1 });
  const maxWave = Math.max(2, base.waveHeight);
  const profile = {
    boats: base.boats, payload: base.payload, speed: base.speed, power: base.power, legLength: base.legLength,
    waveHeights: [0, maxWave / 2, maxWave], wavePeriods: [3, 6],
    screeningSeeds: [base.seed, (base.seed + 104729) >>> 0],
    independentSeeds: holdoutOffsets.map(offset => (base.seed + offset) >>> 0),
    auditSeeds: auditOffsets.map(offset => (base.seed + offset) >>> 0),
  };
  const common = makeTrials(base, profile, profile.screeningSeeds);
  const independent = makeTrials(base, profile, profile.independentSeeds);
  const regular = topologies.filter(({sinks}) => !rcOnly || sinks.length === 1)
    .flatMap(topology => [3, 5, 6].flatMap(height => ['1M', 'S2', 'S8'].map(phy => ({
      ...topology, height, phy, copies: 2, marginDb: 3, backhaulMs: topology.sinks.length === 1 ? 0 : 50,
    }))));
  const all = [...regular, ...cachedRelayPlans(base.payload)].map(plan => ({ plan, budget: frameBudget(base, plan) }));
  const siteCount = ({ plan }) => plan.sinks.length + plan.relays.length;
  const candidates = all.filter(({ budget }) => budget.fits).sort((a, b) =>
    siteCount(a) - siteCount(b) || a.plan.sinks.length - b.plan.sinks.length ||
    (a.plan.relayPower ?? base.power) - (b.plan.relayPower ?? base.power) ||
    a.plan.height - b.plan.height || a.budget.totalMs - b.budget.totalMs);
  const progress = { phase: 'screen', rcOnly, total: all.length, eligible: candidates.length, checked: 0, trials: 0, passed: 0,
    independentTrials: independent.length, commonTrials: common.length, profile, closest: null, compact: null, result: null };

  function* check(cases, plan, stopEarly, blockedChannel = null) {
    const stats = { total: cases.length, checked: 0, passed: 0, minReceived: base.boats, maxLatestMs: 0, maxP95Ms: 0,
      minMarginDb: null, maxRelayed: 0, maxCached: 0, totalStranded: 0, totalUncovered: 0, firstFailure: null };
    for (const scenario of cases) {
      const result = evaluate(scenario, plan, { blockedChannel });
      progress.trials++;
      stats.checked++;
      stats.passed += Number(result.pass);
      stats.minReceived = Math.min(stats.minReceived, result.received);
      stats.maxLatestMs = Math.max(stats.maxLatestMs, result.latestMs ?? 0);
      stats.maxP95Ms = Math.max(stats.maxP95Ms, result.p95Ms ?? 0);
      stats.maxRelayed = Math.max(stats.maxRelayed, result.relayed ?? 0);
      stats.maxCached = Math.max(stats.maxCached, ...Object.values(result.cached ?? {}));
      stats.totalStranded += result.heldByRelay ?? 0;
      stats.totalUncovered += result.uncovered ?? 0;
      if (!result.pass && !stats.firstFailure) {
        const { layout, waveHeight, wavePeriod, seed } = scenario;
        const { failureDetails } = evaluate(scenario, plan, { blockedChannel, diagnose: true });
        stats.firstFailure = { layout, waveHeight, wavePeriod, seed, received: result.received,
          stranded: result.heldByRelay, uncovered: result.uncovered, cached: result.cached, details: failureDetails?.slice(0, 1) };
      }
      if (result.marginDb !== null && result.marginDb !== undefined) {
        stats.minMarginDb = Math.min(stats.minMarginDb ?? Infinity, result.marginDb);
      }
      yield;
      if (!result.pass && stopEarly) break;
    }
    return stats;
  }

  function* run() {
    let fallback = null;
    let compact = null;
    for (const candidate of candidates) {
      if (compact && siteCount(candidate) > compact.count + Number(rcOnly)) break;
      const { plan, budget } = candidate;
      progress.phase = 'screen';
      const screened = yield* check(common, plan, true);
      progress.checked++;
      if (!progress.closest || screened.passed > progress.closest.common.passed) progress.closest = { plan, common: screened };
      if (screened.passed !== screened.total) continue;
      progress.phase = 'holdout';
      const verified = yield* check(independent, plan, false);
      if (verified.passed > (progress.closest.independent?.passed ?? -1)) {
        progress.closest = { plan, common: screened, independent: verified };
      }
      if (verified.passed !== verified.total) continue;
      progress.passed++;
      const sites = receiverSites(base);
      const nominalRangeM = [-base.boatHeightSpread, 0, base.boatHeightSpread].map(offset => nominalBleRange({
        power: base.power, loss: base.loss, txHeight: base.boatHeight + offset, rxHeight: plan.height, phy: plan.phy, marginDb: plan.marginDb,
      }));
      progress.result = { base, profile, plan, budget, common: screened, independent: verified, interference: [],
        nominalRangeM,
        sites: [...plan.sinks, ...plan.relays].map(key => ({ ...sites[key], key, role: plan.relays.includes(key) ? 'relay' : 'collector' })),
        schedule: {
          channelsMHz: [...CHANNELS], channelRule: '(UTC second + index + copy) mod 4',
          clockErrorMs: .10,
          boats: Array.from({ length: base.boats }, (_, index) => ({
            registrationSlot: index + 1, firstMs: index * budget.sourceSlots[0].widthMs,
            secondMs: budget.sourceSlots[1].startMs + index * budget.sourceSlots[1].widthMs,
          })),
        },
      };
      progress.phase = 'interference';
      for (const channel of CHANNELS) {
        const stats = yield* check(independent, plan, false, channel);
        progress.result.interference.push({ channel, ...stats });
      }
      const misses = progress.result.interference.reduce((total, stats) => total + stats.total - stats.passed, 0);
      if (!compact || (compact.count === siteCount(candidate) && misses < compact.misses)) {
        compact = { count: siteCount(candidate), misses, result: progress.result };
      }
      if (!fallback || misses < fallback.misses) fallback = { count: siteCount(candidate), misses, result: progress.result };
      if (misses === 0) break;
    }
    progress.compact = compact && compact !== fallback && compact.result !== fallback.result ? compact.result : null;
    progress.result = fallback?.result ?? null;
    if (progress.result && rcOnly) {
      progress.phase = 'audit';
      const cases = makeTrials(base, profile, profile.auditSeeds);
      const { plan } = progress.result;
      const audit = { clean: yield* check(cases, plan, false), interference: [] };
      for (const channel of CHANNELS) {
        const stats = yield* check(cases, plan, false, channel);
        audit.interference.push({ channel, ...stats });
      }
      progress.result.audit = audit;
    }
    progress.phase = 'complete';
  }

  return { progress, tasks: run() };
}
