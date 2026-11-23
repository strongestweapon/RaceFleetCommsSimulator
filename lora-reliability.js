import { evaluate, loraScheduleBudget, normalize, rankResult } from './engine.js';
import { ILCA_LAYOUTS } from './ilca-course.js';

const PROFILES = [
  { channels: 4, sf: 7, bw: 250, copies: 1 },
  { channels: 4, sf: 7, bw: 500, copies: 2 },
  { channels: 8, sf: 7, bw: 125, copies: 1, receiver: 'sx1302-125', explicitHeader: true },
  { channels: 6, sf: 7, bw: 250, copies: 2 },
  { channels: 8, sf: 7, bw: 250, copies: 2 },
  { channels: 8, sf: 7, bw: 500, copies: 3 },
];
const screeningOffsets = [0, 104729];
const auditOffsets = [0x02417549, 0x243f6a88, 0x94d049bb, 0x9e3779b9, 0xbb67ae85, 0xd192e819];

function conditions(base, waves, offsets, duration) {
  return [...new Set(waves)].flatMap(waveHeight => ILCA_LAYOUTS.flatMap(layout => [3,6].flatMap(wavePeriod =>
    offsets.map(offset => ({ layout, waveHeight, wavePeriod, duration, seed: (base.seed + offset) >>> 0 })))));
}

function* inspect(cases, config, status, run, { early = false } = {}) {
  const stats = { pass: 0, total: cases.reduce((n,c) => n + c.duration, 0), checked: 0, minReceived: config.boats,
    maxP95Ms: 0, firstFailure: null, failures: { unsent: 0, range: 0, interference: 0, late: 0 } };
  for (const scenario of cases) {
    const report = run({ ...config, ...scenario }).lora;
    const rounds = report.fleet.rounds;
    stats.pass += report.fleet.complete;
    stats.checked += rounds.length;
    status.trials += rounds.length;
    stats.minReceived = Math.min(stats.minReceived, ...rounds.map(round => round.received));
    stats.maxP95Ms = Math.max(stats.maxP95Ms, (report.latency95 ?? 0) * 1000);
    for (const cause of Object.keys(stats.failures)) stats.failures[cause] += report.failures[cause];
    if (!stats.firstFailure && report.fleet.complete < rounds.length) {
      const round = rounds.find(round => round.received < config.boats);
      stats.firstFailure = { ...scenario, reportTiming: config.reportTiming, ...round, boats: config.boats,
        settings: config, counts: report.diagnostics?.counts, example: report.diagnostics?.example };
    }
    yield;
    if (early && stats.firstFailure) break;
  }
  return stats;
}

export function createLoraReliability(input, options = {}) {
  const base = normalize({ ...input, power: options.maxPower ?? input.power, speed: input.speed || 5, collectors: 1,
    mac: 'tdma', hz: 1, duration: 1, deadline: 1, reportTiming: 'synchronized' });
  const wave = normalize({ waveHeight: options.maxWave ?? 2 }).waveHeight;
  const waves = [0, wave / 2, wave];
  const screen = conditions(base, waves, screeningOffsets, 4);
  const audit = conditions(base, [0, wave / 4, wave / 2, 3 * wave / 4, wave], auditOffsets, 8);
  const knownStart = { layout: 'ilcaStart', waveHeight: 0, wavePeriod: 3, duration: 1, seed: 310019 };
  const knownOffsets = [310019, 330017, 350003, 370003, 390007, 410009].map(seed => (seed - base.seed) >>> 0);
  const crossCheck = conditions(base, [0, wave], knownOffsets, 4);
  const heights = [...new Set([base.receiverHeight, 3, 6, 8, 10])].sort((a,b) => a-b);
  const candidates = [];
  let total = 0;
  for (const mode of PROFILES) {
    const { channels, sf, bw, copies, receiver, explicitHeader } = mode;
    for (const receiverHeight of heights) for (const targetRssi of [-82, -86, null]) {
      total++;
      const config = { ...base, receiverHeight, channels, sf, bw, cr: 5, channelSpacing: bw / 500,
        loraSchedule: { copies, targetRssi, minPower: -9, clockErrorMs: 1, overheadBytes: 6, sensitivityMarginDb: 3,
          ...(receiver && { receiver }), ...(explicitHeader && { explicitHeader }) },
      };
      const budget = loraScheduleBudget(config);
      if (budget.fits) candidates.push({ config, budget,
        hardware: channels === 8 && bw === 125 ? 1 : channels });
    }
  }
  candidates.sort((a,b) => a.hardware - b.hardware || a.config.receiverHeight - b.config.receiverHeight ||
    b.budget.copies - a.budget.copies || a.budget.airtimeMs - b.budget.airtimeMs);
  const status = { reliability: true, total, eligible: candidates.length, checked: 0, shortlisted: 0, rechecked: 0,
    trials: 0, passed: 0, excluded: 0, phase: 'screen',
    screenCases: screen.reduce((n,c) => n + c.duration, 1),
    holdoutCases: audit.reduce((n,c) => n + c.duration, 0),
    profile: { waveHeights: [...new Set(waves)], timings: ['synchronized'], layouts: [...ILCA_LAYOUTS],
      power: base.power, adjacent: base.adjacent, screeningSeeds: [...new Set(screen.map(x=>x.seed))],
      auditSeeds: [...new Set(audit.map(x=>x.seed))], crossCheckSeeds: [...new Set(crossCheck.map(x=>x.seed))] },
    firstFailure: null, result: null,
  };
  const run = config => evaluate(config, 'lora', true);
  let winner = null;
  let closest = null;

  function* tasks() {
    for (const candidate of candidates) {
      const { config, budget } = candidate;
      status.phase = 'screen';
      const screened = yield* inspect([knownStart, ...screen], config, status, run, { early: true });
      status.checked++;
      status.firstFailure ??= screened.firstFailure;
      if (!closest || screened.pass > closest.pass) closest = screened;
      if (screened.pass !== screened.total) continue;
      status.shortlisted++;
      status.phase = 'holdout';
      status.rechecked++;
      const heldOut = yield* inspect(audit, config, status, run, { early: true });
      if (heldOut.pass !== heldOut.total) continue;
      const replay = yield* inspect(crossCheck, config, status, run, { early: true });
      if (replay.pass !== replay.total) continue;
      status.passed++;
      winner = { budget, config, screen: screened, heldOut, crossCheck: replay };
      status.result = winner;
      break;
    }
    if (winner) {
      status.phase = 'stress';
      const { config } = winner;
      const rough = wave < 3 ? conditions(base, [3], auditOffsets.slice(0,4), 8) : [];
      winner.rough = yield* inspect(rough, config, status, run);
      const interferenceCases = conditions(base, [0, wave], auditOffsets.slice(0,2), 4);
      winner.interference = [];
      for (let channel = 0; channel < config.channels; channel++) {
        const impaired = { ...config, loraSchedule: { ...config.loraSchedule, blockedChannel: channel } };
        const stats = yield* inspect(interferenceCases, impaired, status, run);
        winner.interference.push({ channel: channel + 1, pass: stats.pass, total: stats.total, minReceived: stats.minReceived });
      }
    }
    status.closest = closest;
    status.phase = 'complete';
  }

  function snapshot(stopped = false) {
    if (!winner) return null;
    const { config, budget, screen, heldOut, crossCheck, rough, interference } = winner;
    const replay = { ...config, ...knownStart };
    const rank = rankResult(run(replay), 'lora');
    const validation = { kind: 'lora-reliability-v1', stopped, profile: status.profile, screen, heldOut, crossCheck,
      rough, interference, slotMs: budget.slotMs, airtimeMs: budget.airtimeMs, guardMs: budget.guardMs, budget };
    return { config: replay, rank, iteration: status.trials, validation };
  }
  return { status, tasks: tasks(), snapshot };
}
