import { readFileSync, writeFileSync } from 'node:fs';
import { ILCA_LAYOUTS } from './ilca-course.js';
import { CHANNELS, frameBudget, receiverSites, simulateScheduledBle } from './scheduled-ble.js';

const { result, shortReportComparison } = JSON.parse(readFileSync(new URL('./ble-rc-only-100-results.json', import.meta.url)));
const base = { ...result.base, payload: shortReportComparison.payload };
const sites = ['windward', 'upperWest', 'upperEast', 'pin', 'west', 'lowerMid', 'east'];
const controlMs = 20;
const positions = receiverSites(base);
const template = shortReportComparison.plan;

function cases(waveHeights, offsets, seconds) {
  return ILCA_LAYOUTS.flatMap(layout => waveHeights.flatMap(waveHeight => offsets.map((offset, index) => ({
    layout, waveHeight, wavePeriod: index % 2 ? 6 : 3, seed: (base.seed + offset) >>> 0, seconds,
  }))));
}

function trialSuite(scenarios, plan, { blockedChannel = null, outage = null, details = false } = {}) {
  let total = 0, passed = 0, minReceived = base.boats, longestGap = 0;
  let allUnheard = 0, allStranded = 0, allUnsent = 0;
  let criticalGap = null;
  const losses = new Map();

  for (const { seconds, ...scenario } of scenarios) {
    const config = { ...base, ...scenario };
    const gaps = new Map();
    const first = outage ? outage.start : 0;
    const last = outage ? outage.end : seconds;
    for (let second = first; second < last; second++) {
      const offlineRelays = outage ? [outage.relay] : [];
      const r = simulateScheduledBle(config, plan, { blockedChannel, second, offlineRelays });
      total++;
      passed += Number(r.pass);
      minReceived = Math.min(minReceived, r.received);
      allUnheard += r.uncovered;
      allStranded += r.heldByRelay;
      allUnsent += r.unsentBoatIds.length;
      const missed = new Set(r.missing);
      for (const boat of gaps.keys()) if (!missed.has(boat)) gaps.delete(boat);
      for (const boat of missed) {
        const start = gaps.get(boat) ?? second;
        gaps.set(boat, start);
        const gap = second - start + 1;
        const cause = r.unsentBoatIds.includes(boat) ? 'unsent' : r.heldBoatIds.includes(boat) ? 'stranded' : 'unheard';
        if (details) {
          const history = losses.get(boat) ?? { boat, missed: 0, longestGap: 0, unheard: 0, stranded: 0, unsent: 0 };
          history.missed++;
          history.longestGap = Math.max(history.longestGap, gap);
          history[cause]++;
          losses.set(boat, history);
        }
        if (gap > longestGap) {
          longestGap = gap;
          criticalGap = { ...scenario, boat, startSecond: start, lastMissingSecond: second, cause };
        }
      }
    }
  }
  const stats = { passed, total, minReceived, longestGap, allUnheard, allStranded, allUnsent, criticalGap };
  if (details) {
    stats.boats = [...losses.values()].sort((a,b) => b.longestGap - a.longestGap || b.missed - a.missed);
    if (criticalGap) {
      const { boat, lastMissingSecond, layout, waveHeight, wavePeriod, seed } = criticalGap;
      const { failureDetails } = simulateScheduledBle({ ...base, layout, waveHeight, wavePeriod, seed }, plan, {
        blockedChannel, second: lastMissingSecond, offlineRelays: outage ? [outage.relay] : [], diagnose: true,
      });
      stats.criticalTrace = failureDetails.find(details => details.boat === boat);
    }
  }
  return stats;
}

function compare(a, b) {
  return b.passed - a.passed || b.minReceived - a.minReceived ||
    a.longestGap - b.longestGap || a.allUnheard + a.allStranded - b.allUnheard - b.allStranded;
}

function worstOutage(scenarios, plan, window) {
  const episodes = plan.relays.map(relay => ({ relay,
    stats: trialSuite(scenarios, plan, { outage: { relay, ...window } }),
  }));
  return episodes.sort((a,b) => compare(b.stats, a.stats))[0]?.stats;
}

const screening = cases([0, 2], [103703], 8);
const screeningOutage = cases([2], [103703], 8);
const verification = cases([0, 1, 2], [480931, 713309], 16);
const outageVerification = cases([1, 2], [480931, 713309], 16);
const screenWindow = { start: 2, end: 6 };
const outageWindow = { start: 4, end: 12 };
function deployment(relays) {
  const plan = { ...template, relays, controlMs,
    relayPhys: Object.fromEntries(relays.map(key => [key, template.relayPhys[key] ?? '2M'])),
    relayCopies: Object.fromEntries(relays.map(key => [key, 2])),
  };
  return { plan, budget: frameBudget(base, plan) };
}
const deployments = Array.from({ length: 2 ** sites.length }, (_, mask) => {
  const relays = sites.filter((site, i) => mask & 2 ** i);
  return deployment(relays);
}).filter(({ budget }) => budget.fits);

const report = { base, positions, controlMs, screening, verification, outageVerification, outageWindow,
  placementsTested: deployments.length, counts: [] };
for (let count = 0; count <= sites.length; count++) {
  const screened = deployments.filter(({ plan }) => plan.relays.length === count)
    .map(entry => ({ ...entry, screen: trialSuite(screening, entry.plan) }));
  if (!screened.length) continue;
  screened.sort((a,b) => compare(a.screen, b.screen));
  const shortlist = screened.slice(0, 4);
  for (const entry of shortlist) entry.outageScreen = worstOutage(screeningOutage, entry.plan, screenWindow);
  shortlist.sort((a,b) => {
    const clean = compare(a.screen, b.screen);
    if (a.screen.passed !== b.screen.passed || !a.outageScreen) return clean;
    return compare(a.outageScreen, b.outageScreen) || clean;
  });
  const { plan, budget, screen } = shortlist[0];
  const normal = trialSuite(verification, plan, { details: true });
  const outages = plan.relays.map(relay => ({ relay,
    during: trialSuite(outageVerification, plan, { outage: { relay, ...outageWindow }, details: true }),
  }));
  const channelTests = count >= 5 ? CHANNELS.map(blockedChannel => ({ blockedChannel,
    ...trialSuite(verification, plan, { blockedChannel, details: true }),
  })) : [];
  report.counts.push({ count, placementOptions: screened.length, plan, budget, screen, normal, outages, channelTests });
  const worst = outages.toSorted((a,b) => compare(b.during, a.during))[0];
  console.log(JSON.stringify({ count, sites: plan.relays, reservedMs: budget.totalMs,
    normal: [normal.passed, normal.total], minReceived: normal.minReceived, longestGap: normal.longestGap,
    worstOutage: worst && { relay: worst.relay, passed: worst.during.passed, total: worst.during.total,
      minReceived: worst.during.minReceived, longestGap: worst.during.longestGap },
    channelTests: channelTests.map(({ blockedChannel, passed, total }) => [blockedChannel, passed, total]),
  }));
}

const five = report.counts.find(entry => entry.count === 5);
if (five) {
  const scenario = { ...outageVerification[0], layout: 'ilcaMark' };
  const outage = five.outages.toSorted((a,b) => compare(b.during, a.during))[0];
  const example = outage?.during.criticalGap ?? scenario;
  const { layout, waveHeight, wavePeriod, seed } = example;
  const timeline = Array.from({ length: scenario.seconds }, (_, second) => {
    const offlineRelays = second >= outageWindow.start && second < outageWindow.end ? [outage.relay] : [];
    const { received, missing, heldBoatIds, unsentBoatIds } = simulateScheduledBle({ ...base, layout, waveHeight, wavePeriod, seed },
      five.plan, { second, offlineRelays });
    const heardWithoutOutage = offlineRelays.length
      ? simulateScheduledBle({ ...base, layout, waveHeight, wavePeriod, seed }, five.plan, { second }).received
      : received;
    return { second, offlineRelays, received, heardWithoutOutage, missing, heldBoatIds, unsentBoatIds };
  });
  report.exampleTimeline = { relay: outage.relay, layout, waveHeight, wavePeriod, seed, timeline };
}

const gateCandidates = [
  ['windward', 'pin', 'gate', 'west', 'lowerMid', 'east'],
  ...['upperWest', 'upperEast'].map(upper => ['windward', upper, 'pin', 'gate', 'west', 'lowerMid']),
  ...['upperWest', 'upperEast', 'lowerMid', 'east'].map(removed => {
    const relays = sites.filter(site => site !== removed);
    relays.splice(relays.indexOf('pin') + 1, 0, 'gate');
    return relays;
  }),
];

function validateDeployment(entry, scenarios, outageScenarios, window) {
  const { plan } = entry;
  const normal = trialSuite(scenarios, plan, { details: true });
  const outages = plan.relays.map(relay => ({ relay,
    during: trialSuite(outageScenarios, plan, { outage: { relay, ...window }, details: true }),
  }));
  const worst = outages.toSorted((a,b) => compare(b.during, a.during))[0];
  return { ...entry, normal, outages, worst };
}

report.originalFive = validateDeployment(deployment(template.relays), verification, outageVerification, outageWindow);
report.gateComparison = gateCandidates.map(relays => validateDeployment(deployment(relays), verification, outageVerification, outageWindow));
report.gateComparison.sort((a,b) => {
  const completeA = a.normal.passed === a.normal.total && a.worst.during.passed === a.worst.during.total;
  const completeB = b.normal.passed === b.normal.total && b.worst.during.passed === b.worst.during.total;
  if (completeA && completeB) return a.plan.relays.length - b.plan.relays.length || a.budget.totalMs - b.budget.totalMs;
  return Number(completeB) - Number(completeA) || compare(a.normal,b.normal) || compare(a.worst.during,b.worst.during);
});

const auditCases = cases([0, 1, 2], [1581071, 1887499], 20);
const auditOutageCases = cases([1, 2], [1581071, 1887499], 20);
const auditWindow = { start: 5, end: 15 };
const audited = validateDeployment(report.gateComparison[0], auditCases, auditOutageCases, auditWindow);
const auditChannelTests = CHANNELS.map(blockedChannel => ({ blockedChannel,
  ...trialSuite(auditCases, audited.plan, { blockedChannel, details: true }),
}));
report.gateAudit = { cases: auditCases, outageCases: auditOutageCases, outageWindow: auditWindow,
  result: audited, channelTests: auditChannelTests };
console.log(JSON.stringify({ gateAudit: { sites: audited.plan.relays, reservedMs: audited.budget.totalMs,
  normal: [audited.normal.passed, audited.normal.total],
  outages: audited.outages.map(({relay,during}) => [relay,during.passed,during.total,during.minReceived,during.longestGap]),
  channels: auditChannelTests.map(({blockedChannel,passed,total}) => [blockedChannel,passed,total]),
} }));

if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n');
