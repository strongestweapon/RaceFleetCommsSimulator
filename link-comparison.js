import { ILCA_LAYOUTS } from './ilca-course.js';
import { antennaLoss, makeScene, nodeState, normalize, rng } from './engine.js';

export const COMPARISON_VERSION = 1;
const COURSE_WINDOW_SECONDS = 180;
export const MODES = Object.freeze({
  sub: { label: '920 MHz LoRa', color: '#30e5fa' },
  css: { label: '2.4 GHz LoRa', color: '#ff9e30' },
  ble: { label: 'BLE 1M GATT', color: '#8daaff' },
  coded: { label: 'BLE Coded GATT', color: '#e99cff' }
});
const radio = (txCap, rxGain) => ({ txCap, txGain: 2, txEfficiency: 63, txLoss: 1, rxGain, rxEfficiency: 80, rxLoss: 1 });
export const COMPARISON_DEFAULTS = {
  boats: 100, hz: 1, payload: 24, target: 99, deadline: 1000, distance: 2000,
  boatHeight: 1, coachHeight: 2, model: 'surface', sigma: 4, margin: 3, excess: 0,
  waveHeight: 0, wavePeriod: 4, body: 0, shadowSide: 'stern', polarization: 1, wavesDb: 0,
  collision: 0, lbtBusy: 0, coexistence: 0, front: 'ble', frontDelay: 30, frontReconnect: 0, frontOutage: 0,
  saveMode: 'domestic', equalEirp: 6, krChannels: 8, cssRadios: 3, bleRadios: 1, connections: 3,
  maxAttempts: 3, loraHeader: 4, mic: 4, guard: 2, holdoff: 15,
  layout: 'ilcaBeat', legLength: 1100, spacing: 70, leewardOffset: 93, speed: 5, seed: 20261119,
  radios: { sub: radio(14, 3), css: radio(13, 3), ble: radio(9, 2), coded: radio(9, 2) }
};
export const COMPARISON_FIELDS = {
  hz: [0.25, 20, 0.25], payload: [1, 192, 1], target: [50, 100, 0.1], deadline: [10, 5000, 10],
  distance: [25, 20000, 25], boatHeight: [0.2, 10, 0.1], coachHeight: [0.2, 20, 0.1],
  sigma: [0, 20, 0.5], margin: [0, 20, 0.5], excess: [0, 40, 0.5], waveHeight: [0, 3, 0.25],
  wavePeriod: [2, 8, 0.5], body: [0, 30, 0.5], polarization: [0, 2, 0.1], wavesDb: [0, 10, 0.5],
  collision: [0, 50, 0.1], lbtBusy: [0, 50, 0.1], coexistence: [0, 50, 0.1], frontDelay: [0, 2000, 1],
  frontReconnect: [0, 3600, 0.1], frontOutage: [0, 300, 0.1], equalEirp: [-20, 8, 0.5], krChannels: [1, 8, 1],
  cssRadios: [1, 3, 1], bleRadios: [1, 40, 1], connections: [1, 9, 1], maxAttempts: [1, 3, 1],
  loraHeader: [0, 32, 1], mic: [0, 16, 1], guard: [0.5, 20, 0.5], holdoff: [0, 100, 1],
  legLength: [400, 2200, 100], spacing: [10, 250, 5], leewardOffset: [-300, 200, 1],
  speed: [0, 15, 0.5], seed: [0, 4294967295, 1]
};
export const ANTENNA_FIELDS = { txCap: [-15, 22, 0.5], txGain: [-15, 12, 0.5], txEfficiency: [1, 100, 1],
  txLoss: [0, 40, 0.5], rxGain: [-15, 15, 0.5], rxEfficiency: [1, 100, 1], rxLoss: [0, 40, 0.5] };
const enumValues = { boats: [30, 100], model: ['free', 'surface'], saveMode: ['domestic', 'equal'],
  front: ['ble', 'wired'], shadowSide: ['stern', 'bow', 'port', 'starboard'] };
const bounded = (input, fallback, [min, max, step]) => {
  const n = Number(input);
  if (input === '' || input == null || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, step === 1 ? Math.round(n) : n));
};
export function comparisonSettings(input = {}) {
  input ??= {};
  const c = { ...COMPARISON_DEFAULTS, radios: {} };
  for (const [key, bounds] of Object.entries(COMPARISON_FIELDS)) c[key] = bounded(input[key], c[key], bounds);
  for (const [key, values] of Object.entries(enumValues)) if (values.includes(input[key])) c[key] = input[key];
  c.layout = normalize({ layout: input.layout }).layout;
  for (const id of Object.keys(MODES)) {
    c.radios[id] = {};
    for (const [key, bounds] of Object.entries(ANTENNA_FIELDS)) {
      c.radios[id][key] = bounded(input.radios?.[id]?.[key], COMPARISON_DEFAULTS.radios[id][key], bounds);
    }
  }
  return c;
}

export const offeredKbps = (boats, bytes, hz) => boats * bytes * hz * 8 / 1000;
export function sx1262Airtime(sf, bw, bytes, { preamble = 12, crc = true, implicit = false } = {}) {
  const symbolMs = 2 ** sf / bw;
  const effectiveSf = symbolMs >= 16.384 ? sf - 2 : sf;
  const bits = Math.max(0, 8 * bytes + (crc ? 16 : 0) - 4 * sf + (sf >= 7 ? 8 : 0) + (implicit ? 0 : 20));
  return (preamble + (sf < 7 ? 6.25 : 4.25) + 8 + 5 * Math.ceil(bits / (4 * effectiveSf))) * symbolMs;
}
export function sx1280Airtime(sf, bw, bytes, { preamble = 12, crc = true, implicit = false } = {}) {
  const effectiveSf = sf > 10 ? sf - 2 : sf;
  const bits = Math.max(0, 8 * bytes + (crc ? 16 : 0) - 4 * sf + (sf >= 7 ? 8 : 0) + (implicit ? 0 : 20));
  return (preamble + (sf < 7 ? 6.25 : 4.25) + 8 + 5 * Math.ceil(bits / (4 * effectiveSf))) * 2 ** sf / bw;
}
export function bleAirtime(phy, llBytes) {
  const [fixed, bit] = { '1M': [80, 8], S2: [462, 16], S8: [720, 64] }[phy];
  return (fixed + bit * llBytes) / 1000;
}
export function waterPathLoss(meters, mhz, txHeight, rxHeight, model) {
  const d = Math.max(1, meters);
  const fs = 20 * Math.log10(4 * Math.PI * d * mhz * 1e6 / 299792458);
  if (model === 'free') return fs;
  return Math.max(fs, 40 * Math.log10(d) - 20 * Math.log10(txHeight * rxHeight));
}

const KR_FREQ = [922.1, 922.3, 922.5, 922.7, 922.9, 923.1, 923.3, 921.9];
const KR_EIRP = 10 * Math.log10(25);
const SUB_SENS = [-121, -123.5, -127, -129, -132.5, -135.5, -138, -141];
const CSS = [
  { bw: 812.5, txCap: 8, sensitivity: [-105, -108, -112, -115, -117, -120, -123, -126] },
  { bw: 1625, txCap: 11, sensitivity: [-99, -103, -106, -109, -111, -114, -117, -120] }
];
const CSS_FREQUENCIES = [2405, 2440, 2475];
const isBle = id => id === 'ble' || id === 'coded';
const subFrame = c => c.payload + c.loraHeader + c.mic;
function codedVariant(phy, kbps, sensitivity, c) {
  const valueBytes = Math.max(43, c.payload);
  const pduBytes = valueBytes + 7 + (c.mic ? 4 : 0);
  const emptyMs = bleAirtime(phy, 0);
  const airtimeMs = bleAirtime(phy, pduBytes);
  return { phy, kbps, sensitivity, valueBytes, pduBytes, airtimeMs, emptyMs,
    eventMs: airtimeMs + 2 * emptyMs + 0.45, idleMs: 2 * emptyMs + 0.2, bw: null };
}
function variants(id, c) {
  if (id === 'ble') return [codedVariant('1M', 1000, -97.5, c)];
  if (id === 'coded') return [codedVariant('S2', 500, -101, c), codedVariant('S8', 125, -104.5, c)];
  const band = id === 'sub' ? [{ bw: 125, txCap: 22, sensitivity: SUB_SENS }] : CSS;
  return band.flatMap(({ bw, txCap, sensitivity }) => sensitivity.map((sens, i) => {
    const sf = i + 5;
    const airtime = id === 'sub' ? sx1262Airtime : sx1280Airtime;
    return { phy: `SF${sf} / ${bw} kHz / 4:5`, sf, bw, txCap, sensitivity: sens,
      valueBytes: subFrame(c), airtimeMs: airtime(sf, bw, subFrame(c)), kbps: sf * bw / 2 ** sf };
  }));
}

function power(c, id, variant, channel, smallLoss) {
  const { txCap, txGain, txEfficiency, txLoss, rxGain, rxEfficiency, rxLoss } = c.radios[id];
  const gainReduction = id === 'css' || isBle(id) ? Math.max(0, txGain - 6) : 0;
  const chipCap = isBle(id) ? 20 : variant.txCap;
  const netTx = txGain + 10 * Math.log10(txEfficiency / 100) - txLoss - smallLoss;
  const netRx = rxGain + 10 * Math.log10(rxEfficiency / 100) - rxLoss;
  const regulatoryCap = id === 'sub' ? (channel < 7 ? KR_EIRP : 10) : isBle(id) ? 10 : Infinity;
  const cap = Math.min(regulatoryCap, c.saveMode === 'equal' ? c.equalEirp : Infinity);
  const maxConducted = Math.min(txCap, chipCap - gainReduction, cap - netTx);
  // BLE PA uses discrete 3 dB settings. Match simultaneous nominal EIRP only in RF-only mode.
  const conducted = isBle(id) && c.saveMode === 'domestic' ? 3 * Math.floor((maxConducted + 1e-9) / 3) : maxConducted;
  const eirp = conducted + netTx;
  // Connected BLE needs central requests/acks too. Assume the same conducted setting on the coach
  // and enforce its own design EIRP ceiling. Reciprocity shares the path loss.
  const coachCap = Math.min(txCap, 20 - Math.max(0, rxGain - 6), cap - netRx);
  const coachPower = c.saveMode === 'domestic' ? 3 * Math.floor((coachCap + 1e-9) / 3) : coachCap;
  const reverse = coachPower + netRx + netTx;
  const linkPower = isBle(id) ? Math.min(eirp + netRx, reverse) : eirp + netRx;
  return { conducted, eirp, netRx, netTx, linkPower, coachEirp: isBle(id) ? coachPower + netRx : null };
}

function frontStats(c, id) {
  const active = !isBle(id) && c.front === 'ble';
  return { active, delay: active ? c.frontDelay : 0,
    availability: active && c.frontReconnect > 0 ? Math.max(0, 1 - c.frontOutage / c.frontReconnect) : 1 };
}

export function schedulablePlans(c, id, boats, hz, smallLoss = 0) {
  const ble = isBle(id);
  const maxLanes = id === 'sub' ? c.krChannels : id === 'css' ? c.cssRadios : c.bleRadios;
  const period = 1000 / hz;
  const front = frontStats(c, id);
  // One synchronized generation epoch. No backlog is carried past the next report in this scheduler.
  const budget = Math.min(period, c.deadline) - front.delay;
  if (budget <= 0 || (ble && boats > maxLanes * c.connections)) return [];
  const plans = [];
  for (const variant of variants(id, c)) {
    const first = ble ? Math.ceil(boats / c.connections) : 1;
    const last = ble ? first : Math.min(boats, maxLanes);
    for (let lanes = first; lanes <= last; lanes++) {
      const perLane = Math.ceil(boats / lanes);
      const frequencies = id === 'sub' ? KR_FREQ.slice(0, lanes) : id === 'css' ? CSS_FREQUENCIES.slice(0, lanes) : [];
      const powers = Array.from({ length: ble ? 1 : lanes }, (_, lane) => power(c, id, variant, lane, id === 'sub' ? smallLoss : 0));
      const ccaMs = id === 'sub' ? 5 : 0;
      if (c.saveMode === 'equal' && powers.some(p => p.eirp < c.equalEirp - 0.001)) continue;
      const firstBusy = id === 'sub' ? c.lbtBusy / 100 : 0;
      const retryCca = firstBusy ? c.holdoff + ccaMs : 0;
      const slot = variant.airtimeMs + ccaMs + retryCca + c.guard;
      const busy = firstBusy ** 2;
      const collision = 1 - (1 - c.collision / 100) * (id === 'css' && front.active ? 1 - c.coexistence / 100 : 1);
      for (let attempts = 1; attempts <= c.maxAttempts; attempts++) {
        for (const interval of ble ? [15, 30] : [0]) {
          // Reserve a whole connection round with all peers active. 37 hopping frequencies
          // are a channel map, not parallel demodulators. DLE and ATT MTU are required.
          const round = ble ? perLane * variant.eventMs : perLane * slot;
          const offTime = id === 'sub' ? variant.airtimeMs + retryCca + 50 : 0;
          const retryStep = ble ? interval : Math.max(round, offTime);
          const span = ble ? attempts * interval + round : round + (attempts - 1) * retryStep;
          if (span > budget + 1e-8 || (ble && round > interval) || period - (attempts - 1) * retryStep < offTime) continue;
          const idleAir = ble ? 2 * variant.emptyMs + 0.15 : 0;
          const baselineTx = ble ? variant.emptyMs * 100 / interval : 0;
          const extraTx = (variant.airtimeMs - (ble ? variant.emptyMs : 0)) * attempts * hz / 10;
          const payloadAir = ble ? variant.airtimeMs + 2 * variant.emptyMs + 0.3 - idleAir : variant.airtimeMs;
          const airOccupancy = (ble ? perLane * idleAir * 100 / interval : 0) + perLane * payloadAir * attempts * hz / 10;
          const medium = (1 - busy) * (1 - collision);
          const mediumSuccess = 1 - (1 - medium) ** attempts;
          plans.push({ ...variant, id, lanes, frequencies, powers, ccaMs, slot, span, round, interval, retryStep, attempts,
            perLane, front, medium, mediumSuccess, busy, firstBusy, retryCca, collision, packetsPerSecond: boats * hz,
            hardwareCount: id === 'sub' ? 1 : lanes, idleAir, baselineTx, txDuty: baselineTx + extraTx,
            airOccupancy, reservePct: ble ? perLane * variant.eventMs * 100 / interval : round * attempts * hz / 10,
            period, budget, channels: ble ? 37 : lanes, upper: front.availability * mediumSuccess });
        }
      }
    }
  }
  return plans;
}

// A common fleet layout and set of environment samples are reused across all radios.
// The range scan scales distances from the same scene. The course keeps real scene distances.
function makeGeometry(c, boats, seed = c.seed) {
  const cfg = { ...normalize({ ...c, boats, seed, boatHeightSpread: 0, collectors: 1, relays: 0 }),
    antennaShadow: c.body, boatHeight: c.boatHeight, receiverHeight: c.coachHeight };
  const scene = makeScene(cfg);
  return { cfg, scene, nodes: scene.nodes.slice(0, boats), rc: scene.nodes[boats] };
}
function environment(c, geometry, t) {
  const { cfg, nodes, rc } = geometry;
  const to = nodeState(cfg, rc, t);
  return nodes.map(node => {
    const from = nodeState(cfg, node, t);
    const shadow = antennaLoss({ ...cfg, antennaShadow: c.body }, { ...from, roll: 0 }, { ...to, roll: 0 });
    const orientation = Math.max(0, antennaLoss(cfg, from, to) - shadow);
    const boatHeight = Math.max(0.12, from.height + 0.35 * (from.elevation - to.elevation));
    const coachHeight = Math.max(0.12, to.height + 0.35 * (to.elevation - from.elevation));
    return { distance: Math.hypot(from.x - to.x, from.y - to.y), boatHeight, coachHeight,
      excess: c.excess + shadow + orientation * c.polarization + c.wavesDb * Math.max(0, from.waveFade / 3) };
  });
}
function sceneInputs(c, boats) {
  const geometry = makeGeometry(c, boats);
  const times = c.waveHeight || c.speed ? Array.from({ length: 13 }, (_, i) => i * COURSE_WINDOW_SECONDS / 12) : [0];
  const samples = times.map(t => environment(c, geometry, t));
  const farthest = Math.max(1, ...samples.flat().map(p => p.distance));
  const scaled = samples.map(frame => {
    const factor = farthest / Math.max(1, ...frame.map(p => p.distance));
    return frame.map(p => ({ ...p, distance: p.distance * factor }));
  });
  const order = samples[0].map(({ distance }, i) => ({ i, distance })).sort((a, b) => b.distance - a.distance).map(x => x.i);
  return { samples, scaled, farthest, order };
}

function normalCdf(x) {
  if (x > 8) return 1;
  if (x < -8) return 0;
  const z = Math.abs(x), t = 1 / (1 + 0.2316419 * z);
  const tail = 0.3989422804014327 * Math.exp(-0.5 * z * z) * t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x < 0 ? tail : 1 - tail;
}
function assignment(plan, order) {
  const result = [];
  const rankedLanes = Array.from({ length: plan.lanes }, (_, lane) => lane)
    .sort((a, b) => (plan.powers[b]?.linkPower ?? 0) - (plan.powers[a]?.linkPower ?? 0));
  for (let i = 0; i < order.length; i++) {
    // Fill the weaker 8th KR lane with the closest boats. Fill all equally powered
    // lanes round-robin first so distant boats don't share a whole series of slots.
    const lastWeaker = plan.id === 'sub' && plan.lanes === 8 && plan.powers[7].eirp < plan.powers[0].eirp;
    const strongLanes = lastWeaker ? 7 : plan.lanes;
    const weak = i >= strongLanes * plan.perLane;
    const lane = weak ? rankedLanes[7] : rankedLanes[i % strongLanes];
    const slotIndex = weak ? i - strongLanes * plan.perLane : Math.floor(i / strongLanes);
    result[order[i]] = { lane, slotIndex };
  }
  return result;
}
function link(c, plan, lane, point, scale) {
  const p = plan.powers[lane] ?? plan.powers[0];
  const mhz = plan.frequencies[lane] ?? 2440;
  const distance = Math.max(1, point.distance * scale);
  const loss = waterPathLoss(distance, mhz, point.boatHeight, point.coachHeight, c.model) + point.excess;
  const rssi = p.eirp + p.netRx - loss;
  return { distance, rssi, effectiveMargin: p.linkPower - loss - plan.sensitivity - c.margin };
}
function pLink(margin, sigma) {
  return sigma ? normalCdf(margin / sigma) : Number(margin >= 0);
}
function waitBounds(plan, slotIndex, attempt) {
  if (isBle(plan.id)) {
    const fixed = (plan.phy === '1M' ? 0.1 : 0.2) + plan.emptyMs + plan.airtimeMs + attempt * plan.interval;
    return [fixed, fixed + plan.interval];
  }
  const fixed = plan.front.delay + slotIndex * plan.slot + plan.ccaMs + plan.airtimeMs + attempt * plan.retryStep;
  return [fixed, fixed];
}
function percentile(points, fraction) {
  let total = 0;
  const target = points.reduce((sum, p) => sum + p.weight, 0) * fraction;
  if (!target) return null;
  for (const row of points.sort((a, b) => a.value - b.value)) {
    total += row.weight;
    if (total >= target) return row.value;
  }
  return points.at(-1).value;
}
function evaluatePlan(c, plan, inputs, scale, detail = false) {
  const { samples, order } = inputs;
  const slots = plan.assignment ??= assignment(plan, order);
  let worst = 1, mean = 0;
  const delays = [], boats = [];
  for (let i = 0; i < order.length; i++) {
    const { lane, slotIndex } = slots[i];
    let sum = 0, worstRssi = Infinity, worstMargin = Infinity, farthest = 0;
    for (const frame of samples) {
      const record = link(c, plan, lane, frame[i], scale);
      sum += pLink(record.effectiveMargin, c.sigma);
      if (detail) {
        worstRssi = Math.min(worstRssi, record.rssi);
        worstMargin = Math.min(worstMargin, record.effectiveMargin);
        farthest = Math.max(farthest, record.distance);
      }
    }
    const rf = sum / samples.length;
    const probability = rf * plan.upper;
    mean += probability;
    worst = Math.min(worst, probability);
    if (!detail) continue;
    let averageDelay = 0;
    const localDelays = [];
    for (let a = 0; a < plan.attempts; a++) {
      const weight = rf * plan.front.availability * (1 - plan.medium) ** a * plan.medium;
      const [min, max] = waitBounds(plan, slotIndex, a);
      const delayed = plan.firstBusy / (1 + plan.firstBusy);
      averageDelay += weight * ((min + max) / 2 + delayed * plan.retryCca);
      if (min === max) {
        localDelays.push({ value: min, weight: weight * (1 - delayed) });
        if (delayed) localDelays.push({ value: min + plan.retryCca, weight: weight * delayed });
      } else {
        for (const q of [0.1, 0.3, 0.5, 0.7, 0.9]) localDelays.push({ value: min + q * (max - min), weight: weight / 5 });
      }
    }
    delays.push(...localDelays);
    const failedMedium = plan.front.availability * rf * (1 - plan.mediumSuccess);
    const busyShare = plan.medium < 1 ? plan.busy / (1 - plan.medium) : 0;
    boats.push({ boat: i + 1, lane: lane + 1, farthest, rssi: worstRssi, margin: worstMargin,
      probability, weak: plan.front.availability * (1 - rf), collision: failedMedium * (1 - busyShare), busy: failedMedium * busyShare,
      upstream: 1 - plan.front.availability, p50: percentile(localDelays, 0.5), p95: percentile(localDelays, 0.95),
      aoi: probability ? plan.period * (1 / probability - 0.5) + averageDelay / probability : null });
  }
  mean /= order.length;
  const result = { worst, mean };
  if (detail) return { ...result, boats, worstBoat: boats.reduce((a, b) => b.probability < a.probability ||
      (b.probability === a.probability && b.margin < a.margin) ? b : a),
    p50: percentile(delays, 0.5), p95: percentile(delays, 0.95), farthest: inputs.farthest * scale };
  return result;
}

function orderPlans(c, a, b) {
  const meets = p => p + 1e-10 >= c.target / 100;
  if (meets(a.worst) !== meets(b.worst)) return meets(a.worst) ? -1 : 1;
  if (meets(a.worst)) {
    // Minimize receiver hardware, then favor the most reliable plan for the worst boat.
    return a.plan.hardwareCount - b.plan.hardwareCount || b.worst - a.worst ||
      a.plan.txDuty - b.plan.txDuty || a.plan.span - b.plan.span;
  }
  return b.worst - a.worst || b.mean - a.mean || a.plan.airOccupancy - b.plan.airOccupancy;
}
function bestAt(c, plans, inputs, scale, detail = false) {
  let best;
  for (const plan of plans) {
    const summary = evaluatePlan(c, plan, inputs, scale);
    const current = { ...summary, plan };
    if (!best || orderPlans(c, current, best) < 0) best = current;
  }
  if (!best) return { status: 'capacity', mean: 0, worst: 0, plan: null };
  const status = best.worst + 1e-10 >= c.target / 100 ? 'pass' :
    best.plan.upper + 1e-10 < c.target / 100 ? 'availability' : 'link';
  return { ...best, ...detail && evaluatePlan(c, best.plan, inputs, scale, true), status };
}

function maxRange(c, plans, inputs) {
  const eligible = plans.filter(p => p.upper + 1e-10 >= c.target / 100);
  const passes = distance => eligible.some(plan => evaluatePlan(c, plan, inputs, distance / inputs.farthest).worst + 1e-10 >= c.target / 100);
  if (!eligible.length || !passes(1)) return { meters: 0, capped: false, plan: null };
  const limit = 30000;
  if (passes(limit)) return { meters: limit, capped: true, plan: bestAt(c, eligible, inputs, limit / inputs.farthest).plan };
  let lo = 1, hi = limit;
  while (hi - lo > 1) {
    const mid = (hi + lo) / 2;
    if (passes(mid)) lo = mid;
    else hi = mid;
  }
  const meters = Math.floor(lo);
  return { meters, capped: false, plan: bestAt(c, eligible, inputs, meters / inputs.farthest).plan };
}

const singlePoint = (c, distance, boats = 1) => ({
  farthest: distance, order: Array.from({ length: boats }, (_, i) => i),
  samples: [Array.from({ length: boats }, () => ({ distance, boatHeight: c.boatHeight, coachHeight: c.coachHeight, excess: c.excess }))]
});
function maxUpdates(c, id, inputs, boats, distance) {
  // Stable synchronous reports, no overlapping generation epochs. Find the highest
  // passing rate on a 0.25 Hz grid through 20 Hz with the same data/deadline.
  const passes = steps => {
    const plans = schedulablePlans(c, id, boats, steps / 4);
    return plans.some(plan => plan.upper + 1e-10 >= c.target / 100 &&
      evaluatePlan(c, plan, inputs, distance / inputs.farthest).worst + 1e-10 >= c.target / 100);
  };
  let lo = 0, hi = 81;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (passes(mid)) lo = mid;
    else hi = mid;
  }
  const hz = lo / 4;
  const kbps = offeredKbps(boats, c.payload, hz);
  const result = hz ? bestAt(c, schedulablePlans(c, id, boats, hz), inputs, distance / inputs.farthest) : null;
  return { hz, capped: lo === 80, kbps, deliveredKbps: result ? kbps * result.mean : 0 };
}

function boatsAtDistance(c, id) {
  const passes = boats => {
    const inputs = singlePoint(c, c.distance, boats);
    return schedulablePlans(c, id, boats, c.hz).some(plan => plan.upper + 1e-10 >= c.target / 100 &&
      evaluatePlan(c, plan, inputs, 1).worst + 1e-10 >= c.target / 100);
  };
  let lo = 0, hi = 201;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (passes(mid)) lo = mid;
    else hi = mid;
  }
  return { boats: lo, capped: lo === 200 };
}

function seededValidation(c, id, result, boats, { seeds, seconds, course = false }) {
  if (!result.plan) return null;
  const plan = result.plan;
  const reportsPerSeed = Math.floor(seconds * c.hz);
  if (!reportsPerSeed || !seeds) return null;
  const rows = [];
  const totalPerBoat = Array(boats).fill(0);
  const totalAoi = Array(boats).fill(0);
  const timeAoi = Array(boats).fill(0);
  const observed = { weak: 0, collision: 0, busy: 0, upstream: 0, duplicates: 0, attempted: 0, sent: 0 };
  for (let s = 0; s < seeds; s++) {
    const seed = (c.seed + s * 104729) >>> 0;
    const geometry = makeGeometry(c, boats, seed);
    const initial = environment(c, geometry, 0);
    const order = initial.map(({ distance }, i) => ({ i, distance })).sort((a, b) => b.distance - a.distance).map(x => x.i);
    const slots = assignment(plan, order);
    const outageRandom = rng(seed ^ 0x2AC2B);
    const phases = Array.from({ length: boats }, () => outageRandom() * c.frontReconnect);
    const noiseRng = rng(seed ^ 0x531E1);
    const df = Math.exp(-plan.period / 2200);
    const innovation = Math.sqrt(1 - df * df);
    const gaussian = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, noiseRng()))) * Math.cos(2 * Math.PI * noiseRng());
    const noise = Array.from({ length: boats }, gaussian);
    const random = rng(seed ^ 0xFE12);
    const received = Array(boats).fill(0);
    const last = Array(boats).fill(null);
    const latencies = [];
    let completeFrames = 0;
    for (let frame = 0; frame < reportsPerSeed; frame++) {
      const t = frame / c.hz;
      let deliveredInFrame = 0;
      const points = environment(c, geometry, t);
      const scale = course ? 1 : c.distance / Math.max(1, ...points.map(p => p.distance));
      for (let i = 0; i < boats; i++) {
        noise[i] = df * noise[i] + innovation * gaussian();
        const { lane, slotIndex } = slots[i];
        const linked = link(c, plan, lane, points[i], scale).effectiveMargin + c.sigma * noise[i] >= 0;
        const upstream = plan.front.active && c.frontReconnect > 0 && (t + phases[i]) % c.frontReconnect < c.frontOutage;
        let first = null, clear = false, collided = false;
        const wait = random();
        for (let a = 0; a < 3; a++) {
          const busyDraw = random(), secondDraw = random(), collisionDraw = random();
          if (a >= plan.attempts || upstream || (isBle(id) && first !== null)) continue;
          observed.attempted++;
          const deferred = busyDraw < plan.firstBusy;
          if (deferred && secondDraw < plan.firstBusy) continue;
          observed.sent++;
          clear = true;
          if (collisionDraw < plan.collision) { collided = true; continue; }
          if (!linked) continue;
          if (first !== null) { observed.duplicates++; continue; }
          const [min, max] = waitBounds(plan, slotIndex, a);
          first = min + wait * (max - min) + (deferred ? plan.retryCca : 0);
        }
        if (first === null) {
          if (upstream) observed.upstream++;
          else if (!linked && clear) observed.weak++;
          else if (collided) observed.collision++;
          else observed.busy++;
          continue;
        }
        received[i]++;
        deliveredInFrame++;
        latencies.push(first);
        const now = t * 1000 + first;
        if (last[i]) {
          const gap = now - last[i].arrival;
          totalAoi[i] += gap * (last[i].delay + gap / 2);
          timeAoi[i] += gap;
        }
        last[i] = { arrival: now, delay: first };
      }
      if (deliveredInFrame === boats) completeFrames++;
    }
    for (let i = 0; i < boats; i++) {
      totalPerBoat[i] += received[i];
      if (!last[i]) continue;
      const tail = reportsPerSeed * plan.period - last[i].arrival;
      totalAoi[i] += tail * (last[i].delay + tail / 2);
      timeAoi[i] += tail;
    }
    rows.push({ seed, completeFrames, mean: received.reduce((a, b) => a + b, 0) / (boats * reportsPerSeed),
      worst: Math.min(...received) / reportsPerSeed, byBoat: received, received: received.reduce((a, b) => a + b, 0),
      p50: latencies.length ? latencies.sort((a, b) => a - b)[Math.ceil(latencies.length * 0.5) - 1] : null,
      p95: latencies.length ? latencies[Math.ceil(latencies.length * 0.95) - 1] : null });
  }
  const observationsPerBoat = seeds * reportsPerSeed;
  return { seeds: rows, seconds, observationsPerBoat, completeRounds: rows.reduce((acc, row) => acc + row.completeFrames, 0), received: totalPerBoat.reduce((a, b) => a + b, 0), observed,
    byBoat: totalPerBoat.map((received, i) => ({ boat: i + 1, received, probability: received / observationsPerBoat,
      aoi: timeAoi[i] ? totalAoi[i] / timeAoi[i] : null })),
    worstSeed: Math.min(...rows.map(r => r.worst)), bestSeed: Math.max(...rows.map(r => r.worst)),
    worstPooled: Math.min(...totalPerBoat) / observationsPerBoat };
}

export function compareLinks(settings, { seeds = 0, seconds = 60 } = {}) {
  const c = comparisonSettings(settings);
  const actual = sceneInputs(c, c.boats);
  const selected = { ...actual, samples: actual.scaled };
  const allScenes = { [c.boats]: selected };
  const other = c.boats === 30 ? 100 : 30;
  const otherScene = sceneInputs(c, other);
  allScenes[other] = { ...otherScene, samples: otherScene.scaled };
  const phases = Object.fromEntries(ILCA_LAYOUTS.map(layout => [layout, layout === c.layout ? actual : sceneInputs({ ...c, layout }, c.boats)]));
  const distanceScale = c.distance / selected.farthest;
  const charts = {};
  const capacityChart = {};
  const xMax = Math.max(3000, Math.ceil(c.distance * 1.4 / 500) * 500);
  const distances = Array.from({ length: 26 }, (_, i) => Math.max(1, i * xMax / 25));
  const allRates = [...new Set([1, 2, 5, c.hz])].sort((a, b) => a - b);
  const summaries = {};
  for (const id of Object.keys(MODES)) {
    const byFleet = {};
    let selectedPlans;
    for (const boats of [30, 100]) {
      const inputs = allScenes[boats];
      const rates = allRates.map(hz => {
        const plans = schedulablePlans(c, id, boats, hz);
        if (boats === c.boats && hz === c.hz) selectedPlans = plans;
        const atReference = bestAt(c, plans, inputs, c.distance / inputs.farthest);
        return { hz, capacity: plans.length > 0, required: offeredKbps(boats, c.payload, hz),
          range: maxRange(c, plans, inputs), atReference: atReference.status };
      });
      byFleet[boats] = { rates, maxUpdates: maxUpdates(c, id, inputs, boats, c.distance) };
    }
    const atRange = bestAt(c, selectedPlans, selected, distanceScale, true);
    const course = bestAt(c, selectedPlans, actual, 1, true);
    const coursePhases = Object.fromEntries(Object.entries(phases).map(([id, inputs]) => {
      const phase = bestAt(c, selectedPlans, inputs, 1);
      return [id, { status: phase.status, farthest: inputs.farthest, worst: phase.worst, mean: phase.mean }];
    }));
    const range = byFleet[c.boats].rates.find(r => r.hz === c.hz).range;
    const single = singlePoint(c, c.distance);
    const onePlan = schedulablePlans(c, id, 1, c.hz);
    const one = bestAt(c, onePlan, single, 1, true);
    const points = distances.map(meters => {
      const r = bestAt(c, selectedPlans, selected, meters / selected.farthest);
      return { meters, kbps: r.plan ? offeredKbps(c.boats, c.payload, c.hz) * r.mean : null, status: r.status };
    });
    // Range threshold and reference distance are exact sampled points for the chart.
    for (const meters of [c.distance, range.meters].filter(Boolean)) {
      if (points.some(p => p.meters === meters)) continue;
      const r = bestAt(c, selectedPlans, selected, meters / selected.farthest);
      points.push({ meters, kbps: r.plan ? offeredKbps(c.boats, c.payload, c.hz) * r.mean : null, status: r.status });
    }
    charts[id] = points.sort((a, b) => a.meters - b.meters);
    const atReference = byFleet[c.boats].maxUpdates;
    capacityChart[id] = charts[id].filter(p => p.meters <= xMax).map(({ meters }) => {
      const { hz, deliveredKbps } = maxUpdates(c, id, selected, c.boats, meters);
      return { meters, kbps: deliveredKbps, hz,
        status: hz >= c.hz ? 'pass' : 'link' };
    });
    summaries[id] = { byFleet, atRange, course, coursePhases, range, one, singleRange: maxRange(c, onePlan, single),
      singleMaxHz: maxUpdates(c, id, single, 1, c.distance),
      singleBoatsAtDistance: boatsAtDistance(c, id), rxInventory: id === 'sub' ? 1 : id === 'css' ? c.cssRadios : c.bleRadios,
      requiredBleRadios: isBle(id) ? Math.ceil(c.boats / c.connections) : null,
      maxGoodput: atReference,
      validation: seeds ? seededValidation(c, id, atRange, c.boats, { seeds, seconds }) : null,
      courseValidation: seeds ? seededValidation(c, id, course, c.boats, { seeds, seconds, course: true }) : null };
  }
  const compareLoss = extraLoss => maxRange(c, schedulablePlans(c, 'sub', c.boats, c.hz, extraLoss), selected).meters;
  const antennaSweep = [0, 3, 6, 10].map(loss => ({ loss, meters: compareLoss(loss) }));
  const cssRange = summaries.css.range.meters;
  let crossover = null;
  if (cssRange > antennaSweep[0].meters) crossover = 0;
  else if (cssRange > 0 && compareLoss(40) < cssRange) {
    let lo = 0, hi = 40;
    while (hi - lo > 0.1) {
      const mid = (lo + hi) / 2;
      if (compareLoss(mid) >= cssRange) lo = mid;
      else hi = mid;
    }
    crossover = hi;
  }
  return { comparisonVersion: COMPARISON_VERSION, config: c, requiredKbps: offeredKbps(c.boats, c.payload, c.hz),
    farthest: selected.farthest, summaries, charts, capacityChart, xMax, antennaSweep, crossover };
}
