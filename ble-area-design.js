import { normalize } from './engine.js';
import { ILCA_LAYOUTS } from './ilca-course.js';
import { frameBudget, nominalBleRange, simulateScheduledBle } from './scheduled-ble.js';

export const WATER_AREA_LIMITS = Object.freeze({ minLength: 200, maxLength: 10000, minWidth: 100, maxWidth: 5000 });
const CONTROL_MS = 20;

function courseGeometry(length, width, base) {
  const startBuffer = Math.min(90, length * .15);
  const maxY = length - startBuffer;
  return { halfWidth: width / 2, minY: -startBuffer, maxY, windwardY: maxY - Math.min(45, length * .12),
    gateY: Math.min(maxY * .25, Math.max(0, base.leewardOffset)), halfLine: Math.min(width * .46, base.boats * 3.18) };
}

function candidatePlans(base, courseBounds) {
  const { halfWidth, halfLine, minY, maxY, gateY, windwardY } = courseBounds;
  const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const height = base.receiverHeight;
  const nominal = (power, txHeight, phy) => nominalBleRange({
    power, loss: base.loss, txHeight, rxHeight: height, phy, marginDb: 9,
  });
  const reach = nominal(base.power, Math.max(.1, base.boatHeight - base.boatHeightSpread), 'S8');
  const relayReach = Object.fromEntries(['2M', '1M', 'S2'].map(phy => [phy, nominal(20, height, phy)]));
  const rc = { x: halfLine, y: 0, label: 'RC' };
  const siteMap = { rc, pin: { x: -halfLine, y: 0 }, gate: { x: 0, y: gateY }, windward: { x: 0, y: windwardY } };
  const nx = Math.max(3, Math.min(7, Math.ceil(2 * halfWidth / Math.max(100, reach * .75)) + 1));
  const ny = Math.max(3, Math.min(7, Math.ceil((maxY - minY) / Math.max(100, reach * .75)) + 1));
  for (let row = 0; row < ny; row++) {
    for (let column = 0; column < nx; column++) {
      const x = halfWidth * (-.9 + 1.8 * column / (nx - 1));
      const y = gateY + (windwardY - gateY) * row / (ny - 1);
      if (Object.values(siteMap).every(site => distance(site, { x,y }) >= 24)) siteMap[`r${row}-${column}`] = { x,y };
    }
  }
  const geometrySamples = Array.from({ length: 81 }, (_, i) => ({
    x: halfWidth * ((i % 9 - 4) / 4), y: minY + (maxY - minY) * Math.floor(i / 9) / 8,
  }));
  const score = (site, sample) => Math.max(0, 1.4 - distance(site, sample) / reach);
  const choices = Object.keys(siteMap).filter(key => key !== 'rc');
  const basePlan = { sinks: ['rc'], height, relayPower: 20, siteMap, courseBounds, cacheDownstream: true,
    phy: 'S8', copies: 2, marginDb: 3, backhaulMs: 0, sourceSlotStep: .25, controlMs: CONTROL_MS };
  const fastest = frameBudget(base, { ...basePlan, relays: ['pin'], relayPhys: { pin: '2M' } });
  const maxRelays = Math.max(0, Math.floor((1000 - fastest.sourceMs - CONTROL_MS) / (fastest.relayMs + fastest.setupMs)));
  const candidates = [];
  const seen = new Set();
  let overBudget = 0, maxFit = 0;
  for (const [coverage, anchor] of [[1,'pin'], [2,'gate'], [2,'windward'], [2,null], [1,null]]) {
    const order = [];
    const scores = geometrySamples.map(sample => score(rc, sample));
    const remaining = new Set(choices);
    for (let count = 0; count <= Math.min(choices.length, maxRelays); count++) {
      const relays = order.toSorted((a,b) => distance(siteMap[b],rc) - distance(siteMap[a],rc));
      const key = relays.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        const linked = Object.fromEntries(relays.map((name, i) => {
          const links = [rc, ...relays.slice(i + 1).map(next => siteMap[next])];
          const nearest = Math.min(...links.map(site => distance(siteMap[name],site)));
          return [name, ['2M','1M','S2'].find(phy => nearest <= relayReach[phy]) ?? 'S2'];
        }));
        const variants = [linked];
        if (Object.values(linked).some(phy => phy !== '2M')) variants.push(Object.fromEntries(relays.map(name => [name,'2M'])));
        for (const relayPhys of variants) {
          const plan = { ...basePlan, relays, relayPhys, relayCopies: Object.fromEntries(relays.map(name => [name, 2])) };
          const budget = frameBudget(base, plan);
          if (budget.fits) {
            maxFit = Math.max(maxFit, count);
            candidates.push({ plan, budget });
          } else overBudget++;
        }
      }
      if (!remaining.size) break;
      const benefit = name => geometrySamples.reduce((sum,sample,i) =>
        sum + Math.min(Math.max(0, coverage - scores[i]), score(siteMap[name],sample)), 0);
      const next = count === 0 && anchor ? anchor : [...remaining].map(name => ({ name, merit: benefit(name) }))
        .sort((a,b) => b.merit - a.merit)[0].name;
      remaining.delete(next);
      order.push(next);
      geometrySamples.forEach((sample,i) => { scores[i] += score(siteMap[next],sample); });
    }
  }
  candidates.sort((a,b) => a.plan.relays.length - b.plan.relays.length || a.budget.totalMs - b.budget.totalMs);
  return { candidates, maxFit, overBudget, timeCapacity: maxRelays };
}

export function createBleAreaDesign(input, { length, width }, evaluate = simulateScheduledBle) {
  const { minLength, maxLength, minWidth, maxWidth } = WATER_AREA_LIMITS;
  if (!Number.isFinite(length) || !Number.isFinite(width) || length < minLength || length > maxLength || width < minWidth || width > maxWidth) {
    throw new RangeError('수역 길이 또는 폭이 설계 범위를 벗어났습니다.');
  }
  const base = normalize({ ...input, power: Math.min(8, input.power ?? 8), speed: input.speed || 5, hz: 1 });
  const courseBounds = courseGeometry(length, width, base);
  const { candidates, maxFit, overBudget, timeCapacity } = candidatePlans(base, courseBounds);
  const wave = Math.max(2, base.waveHeight);
  const waveHeights = [0, wave / 2, wave];
  const cases = (waves, seeds, seconds) => ILCA_LAYOUTS.flatMap(layout => [...new Set(waves)].flatMap(waveHeight =>
    seeds.flatMap((seed,i) => seconds.map(second => ({ layout, waveHeight, wavePeriod: i % 2 ? 6 : 3, seed, second })))));
  const screen = cases([0, wave], [base.seed], [0, 3]);
  const audit = cases(waveHeights, [480931, 1887499].map(offset => (base.seed + offset) >>> 0), [0, 1, 2, 3]);
  const progress = { area: { length, width, ...courseBounds }, phase: 'screen', rcOnly: true,
    profile: { boats: base.boats, speed: base.speed, payload: base.payload, waveHeights: [...new Set(waveHeights)],
      legLength: courseBounds.windwardY, receiverHeight: base.receiverHeight, power: base.power },
    eligible: candidates.length, overBudget, maxFit, timeCapacity, checked: 0, trials: 0, passed: 0,
    normalMinimum: null, resilientMinimum: null, closest: null, result: null };

  function* check(casesToRun, plan, offlineRelay = null, stopEarly = false) {
    const stats = { total: casesToRun.length, passed: 0, checked: 0, minReceived: base.boats, firstFailure: null };
    for (const { second, ...condition } of casesToRun) {
      const opts = { second, offlineRelays: offlineRelay ? [offlineRelay] : [] };
      const result = evaluate({ ...base, ...condition }, plan, opts);
      progress.trials++;
      stats.checked++;
      stats.passed += Number(result.pass);
      stats.minReceived = Math.min(stats.minReceived, result.received);
      if (!result.pass && !stats.firstFailure) {
        stats.firstFailure = { ...condition, second, missing: result.missing, stranded: result.heldByRelay,
          uncovered: result.uncovered, unsent: result.unsentBoatIds?.length ?? 0, offlineRelay };
      }
      yield;
      if (!result.pass && stopEarly) break;
    }
    return stats;
  }

  function describe(candidate, measured) {
    const { plan } = candidate;
    const anchors = { pin: '핀', gate: '풍하', windward: '풍상' };
    const sites = [{ ...plan.siteMap.rc, key: 'rc', role: 'collector' }, ...plan.relays.map((key,i) => ({
      ...plan.siteMap[key], key, role: 'relay', label: anchors[key] ? `${i+1} ${anchors[key]}` : String(i+1),
    }))];
    return { ...candidate, sites, section: measured, faults: [], base, profile: progress.profile };
  }

  function* run() {
    for (const candidate of candidates) {
      const { plan } = candidate;
      progress.phase = 'screen';
      const screened = yield* check(screen, plan);
      progress.checked++;
      const old = progress.closest;
      if (!old || screened.passed > old.section.passed ||
          screened.passed === old.section.passed && screened.minReceived > old.section.minReceived) {
        progress.closest = describe(candidate, screened);
      }
      if (screened.passed !== screened.total) continue;
      progress.phase = 'holdout';
      const verified = yield* check(audit, plan, null, true);
      if (verified.passed !== verified.total) continue;
      progress.passed++;
      const proposed = describe(candidate, verified);
      if (!progress.normalMinimum) progress.normalMinimum = proposed;
      progress.phase = 'outage';
      for (const relay of plan.relays) {
        const snapshot = yield* check(audit, plan, relay, proposed !== progress.normalMinimum);
        proposed.faults.push({ relay, ...snapshot });
        if (snapshot.passed !== snapshot.total && proposed !== progress.normalMinimum) break;
      }
      if (proposed.faults.every(stats => stats.passed === stats.total)) {
        progress.resilientMinimum = proposed;
        break;
      }
    }
    progress.result = progress.resilientMinimum ?? progress.normalMinimum ?? progress.closest;
    progress.phase = 'complete';
  }
  return { progress, tasks: run() };
}
