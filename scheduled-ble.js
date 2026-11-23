import { createPropagation, ENVIRONMENT_STEP, makeScene, nodeState, normalize } from './engine.js';

// LE PHY frame timing from Bluetooth Core, Vol. 6, Part B, Table 2.1.
export const PHY = Object.freeze({
  '1M': { sensitivity: -94, fixedUs: 80, usPerByte: 8 },
  // Add 3 dB to the short-packet 2M specification for longer relay aggregates.
  '2M': { sensitivity: -89, fixedUs: 44, usPerByte: 4 },
  S2: { sensitivity: -99, fixedUs: 462, usPerByte: 16 },
  S8: { sensitivity: -103, fixedUs: 720, usPerByte: 64 },
});
export const CHANNELS = [2408, 2432, 2456, 2478];
const HEADER_BYTES = 11; // Network 2 B, source 1 B, UTC second 4 B, MIC budget 4 B.
const GUARD_MS = .75;
const CLOCK_MS = .10;
const RELAY_SETUP_MS = 2;
const RELAY_PAYLOAD_BYTES = 251;

export function bleAirMs(payload, phy) {
  const { fixedUs, usPerByte } = PHY[phy];
  return (fixedUs + usPerByte * payload) / 1000;
}

export function nominalBleRange({ power, loss, txHeight, rxHeight, phy, marginDb }) {
  const budget = power - loss - PHY[phy].sensitivity - marginDb;
  const freeSpace = 10 ** ((budget - 20 * Math.log10(2440) + 27.55) / 20);
  const twoRay = 10 ** ((budget + 20 * Math.log10(txHeight * rxHeight)) / 40);
  return Math.min(freeSpace, twoRay);
}

export function frameBudget(config, plan) {
  const sourceSlots = [];
  let sourceMs = 0;
  for (let copy = 0; copy < plan.copies; copy++) {
    const phy = copy === 0 ? plan.phy : plan.backupPhy ?? plan.phy;
    const airMs = bleAirMs(config.payload + HEADER_BYTES, phy);
    const step = plan.sourceSlotStep ?? 1;
    const widthMs = Math.ceil((airMs + GUARD_MS) / step) * step;
    sourceSlots.push({ phy, airMs, widthMs, startMs: sourceMs });
    sourceMs += config.boats * widthMs;
  }
  const reportsPerRelayPacket = Math.floor((RELAY_PAYLOAD_BYTES - HEADER_BYTES) / (config.payload + 1));
  const relayPackets = Math.ceil(config.boats / reportsPerRelayPacket);
  const setupMs = plan.relays.length * RELAY_SETUP_MS;
  let relayMs = 0;
  const relaySlots = plan.relays.map((key, index) => {
    const phy = plan.relayPhys?.[key] ?? 'S2';
    const copies = plan.relayCopies?.[key] ?? plan.copies;
    const airMs = bleAirMs(HEADER_BYTES + reportsPerRelayPacket * (config.payload + 1), phy);
    const widthMs = Math.ceil((airMs + GUARD_MS) * 4) / 4;
    const startMs = sourceMs + (index + 1) * RELAY_SETUP_MS + relayMs;
    relayMs += copies * relayPackets * widthMs;
    return { key, phy, copies, airMs, widthMs, startMs };
  });
  const controlMs = plan.controlMs ?? 0;
  const totalMs = sourceMs + setupMs + relayMs + plan.backhaulMs + controlMs;
  return { sourceSlots, sourceMs, relaySlots, relayPackets, relayMs, setupMs,
    reportsPerRelayPacket, controlMs, totalMs, fits: totalMs <= 1000 };
}

export function receiverSites(config) {
  const half = config.boats * 3.18, length = config.legLength, spread = 4.6 * config.spacing;
  return {
    rc: { x: half, y: 0, label: 'RC' },
    pin: { x: -half, y: 0, label: '핀' },
    gate: { x: 0, y: config.leewardOffset, label: '풍하 게이트' },
    mid: { x: 0, y: .52 * length, label: '코스 중간' },
    west: { x: -.76 * spread, y: .55 * length, label: '코스 중간 좌측' },
    east: { x: .76 * spread, y: .62 * length, label: '코스 중간 우측' },
    upperWest: { x: -.55 * spread, y: .79 * length, label: '풍상 레그 좌측' },
    upperEast: { x: .55 * spread, y: .80 * length, label: '풍상 레그 우측' },
    windward: { x: 0, y: length, label: '풍상 마크' },
    nearRc: { x: .7 * half, y: .23 * length, label: 'RC 쪽 중계' },
    lowerMid: { x: 0, y: .38 * length, label: '풍하 레그 중앙' },
  };
}

export function simulateScheduledBle(input, plan, {
  blockedChannel = null, diagnose = false, second = 0, offlineRelays = [], silentBoats = [],
} = {}) {
  const config = normalize({ ...input, receiverHeight: plan.height, duration: 1, hz: 1, collectors: 1,
    courseBounds: plan.courseBounds });
  const budget = frameBudget(config, plan);
  if (!budget.fits) return { received: 0, pass: false, budget, reason: 'schedule' };
  const scene = makeScene(config);
  const sites = plan.siteMap ?? receiverSites(config);
  const keys = Object.keys(sites);
  const nodes = keys.map((key, i) => ({ ...sites[key], id: config.boats + i, collector: true }));
  // Keep IDs and RF shadow draws stable when comparing receiver placements.
  scene.nodes = [...scene.nodes.slice(0, config.boats), ...nodes];
  const sinks = plan.sinks.map(key => ({ id: nodes[keys.indexOf(key)].id, delay: key === 'rc' ? 0 : plan.backhaulMs }));
  const relays = plan.relays.flatMap((key, index) => offlineRelays.includes(key) ? [] : [
    { key, id: nodes[keys.indexOf(key)].id, reports: new Map(), slot: budget.relaySlots[index] },
  ]);
  const relayByKey = new Map(relays.map(relay => [relay.key, relay]));
  const radio = createPropagation(config, scene, 'ble');
  const arrivals = new Float64Array(config.boats).fill(Infinity);
  const margins = new Float64Array(config.boats).fill(-Infinity);
  const deliveredByRelay = new Uint8Array(config.boats);
  const sourceAttempts = diagnose ? Array.from({ length: config.boats }, () => []) : null;
  const forwarding = diagnose ? [] : null;

  function linkMargins(source, destinations, slot, air, width, phy, channel) {
    const start = slot + (width - air) / 2 - CLOCK_MS;
    const end = start + air + 2 * CLOCK_MS;
    if (channel === blockedChannel) return { start, end, margins: [], channel };
    const txDelta = source >= config.boats ? (plan.relayPower ?? config.power) - config.power : 0;
    const margin = id => radio.power(source, id) + txDelta - PHY[phy].sensitivity;
    radio.advance(second + start / 1000);
    const values = destinations.map(({id}) => margin(id));
    if (radio.advance(second + end / 1000)) {
      for (let i = 0; i < destinations.length; i++) {
        values[i] = Math.min(values[i], margin(destinations[i].id));
      }
    }
    return { start, end, margins: values, channel };
  }
  function attempt(source, destination, index, tx, phy) {
    const time = Math.floor((second + tx.start / 1000) / ENVIRONMENT_STEP) * ENVIRONMENT_STEP;
    const from = nodeState(config, scene.nodes[source], time);
    const to = scene.nodes[destination];
    const marginDb = tx.margins[index] ?? null;
    return { from: source < config.boats ? source + 1 : keys[source - config.boats], to: keys[destination - config.boats],
      position: { x: from.x, y: from.y },
      distanceM: Math.hypot(from.x - to.x, from.y - to.y), timeMs: tx.end, phy, channelMHz: tx.channel,
      marginDb, rssiDbm: marginDb === null ? null : marginDb + PHY[phy].sensitivity,
      outcome: marginDb === null ? 'blocked' : marginDb < plan.marginDb ? 'weak' : 'decoded' };
  }
  function record(boat, end, margin, relayed) {
    if (end > 1000 || margin < plan.marginDb) return;
    if (end < arrivals[boat]) {
      arrivals[boat] = end;
      deliveredByRelay[boat] = Number(relayed);
    }
    margins[boat] = Math.max(margins[boat], margin);
  }
  function cacheReport(relay, boat, margin) {
    if (margin >= plan.marginDb) relay.reports.set(boat, Math.max(margin, relay.reports.get(boat) ?? -Infinity));
  }
  const destinations = [...sinks, ...relays];
  const channel = (id, copy) => CHANNELS[(id + copy + config.seed + second) % CHANNELS.length];
  for (const [copy, block] of budget.sourceSlots.entries()) {
    for (let boat = 0; boat < config.boats; boat++) {
      if (silentBoats.includes(boat + 1)) continue;
      const slot = block.startMs + boat * block.widthMs;
      const tx = linkMargins(boat, destinations, slot, block.airMs, block.widthMs, block.phy, channel(boat, copy));
      if (sourceAttempts) for (const [i, site] of destinations.entries()) sourceAttempts[boat].push(attempt(boat, site.id, i, tx, block.phy));
      for (let i = 0; i < sinks.length; i++) {
        if (tx.margins[i] !== undefined) record(boat, tx.end + sinks[i].delay, tx.margins[i], false);
      }
      for (let i = 0; i < relays.length; i++) {
        cacheReport(relays[i], boat, tx.margins[sinks.length + i]);
      }
    }
  }
  // An offline relay leaves its slots vacant. The rest of the schedule keeps running.
  for (const [index, relay] of relays.entries()) {
    const { phy, copies, widthMs, startMs } = relay.slot;
    const reports = [...relay.reports].sort(([a], [b]) => a - b);
    const next = relayByKey.get(plan.relayNext?.[relay.key]);
    const downstream = plan.cacheDownstream ? relays.slice(index + 1) : next ? [next] : [];
    const listeners = [...sinks, ...downstream];
    for (let copy = 0; copy < copies; copy++) {
      for (let i = 0; i < reports.length; i += budget.reportsPerRelayPacket) {
        const group = reports.slice(i, i + budget.reportsPerRelayPacket);
        const packet = i / budget.reportsPerRelayPacket;
        const airMs = bleAirMs(HEADER_BYTES + group.length * (config.payload + 1), phy);
        const slot = startMs + (copy * budget.relayPackets + packet) * widthMs;
        const tx = linkMargins(relay.id, listeners, slot, airMs, widthMs, phy, channel(relay.id + packet, copy));
        if (forwarding) for (const [j, site] of listeners.entries()) {
          forwarding.push({ ...attempt(relay.id, site.id, j, tx, phy), boats: group.map(([boat]) => boat + 1) });
        }
        for (let j = 0; j < sinks.length; j++) {
          if (tx.margins[j] === undefined) continue;
          for (const [boat, sourceMargin] of group) record(boat, tx.end + sinks[j].delay, Math.min(sourceMargin, tx.margins[j]), true);
        }
        for (const [j, receiver] of downstream.entries()) {
          const margin = tx.margins[sinks.length + j];
          if (margin >= plan.marginDb) {
            for (const [boat, sourceMargin] of group) cacheReport(receiver, boat, Math.min(sourceMargin, margin));
          }
        }
      }
    }
  }
  const delays = [...arrivals].filter(Number.isFinite).sort((a,b) => a - b);
  const missing = [...arrivals.keys()].filter(boat => !Number.isFinite(arrivals[boat])).map(boat => boat + 1);
  const heldBoatIds = missing.filter(id => relays.some(relay => relay.reports.has(id - 1)));
  const unsentBoatIds = missing.filter(id => silentBoats.includes(id));
  const failureDetails = diagnose ? missing.map(boat => ({ boat, source: sourceAttempts[boat - 1],
    relay: forwarding.filter(tx => tx.boats.includes(boat)).map(({ boats, ...tx }) => tx) })) : undefined;
  return { received: delays.length, pass: missing.length === 0, budget, missing, failureDetails,
    latestMs: delays.at(-1) ?? null, p95Ms: delays.length ? delays[Math.ceil(.95 * delays.length) - 1] : null,
    marginDb: missing.length ? null : Math.min(...margins), relayed: deliveredByRelay.reduce((sum, value) => sum + value, 0),
    cached: Object.fromEntries(relays.map(({key,reports}) => [key, reports.size])),
    heldBoatIds, unsentBoatIds, heldByRelay: heldBoatIds.length,
    uncovered: missing.length - heldBoatIds.length - unsentBoatIds.length };
}
