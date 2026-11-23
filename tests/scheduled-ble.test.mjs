import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../engine.js';
import { bleAirMs, CHANNELS, frameBudget, nominalBleRange, simulateScheduledBle } from '../scheduled-ble.js';
import { createBleAutoDesign } from '../ble-auto-design.js';

const mesh = { sinks: ['rc', 'pin', 'west', 'east'], relays: ['windward'],
  height: 6, phy: 'S8', copies: 2, backhaulMs: 50, marginDb: 3 };

test('1 Hz airtime includes radio headers, clock guard, relay capacity and backhaul', () => {
  assert.equal(bleAirMs(35, 'S8'), 2.96);
  assert.equal(bleAirMs(236, 'S2'), 4.238);
  const budget = frameBudget(DEFAULTS, mesh);
  assert.equal(budget.sourceMs, 800);
  assert.equal(budget.relayMs, 120);
  assert.equal(budget.totalMs, 972);
  assert.equal(budget.reportsPerRelayPacket, 9);
  assert.equal(simulateScheduledBle({...DEFAULTS, boats: 110}, mesh).reason, 'schedule');
});

test('RC-only model distinguishes ships heard by a relay from ships heard by no site', () => {
  const scenario = { ...DEFAULTS, layout: 'ilcaMark', speed: 5, waveHeight: 2, wavePeriod: 3, seed: 2772328737 };
  const direct = { ...mesh, sinks: ['rc'], relays: [], backhaulMs: 0 };
  const relays = ['windward', 'pin', 'lowerMid', 'east'];
  const star = { ...direct, relays, phy: 'S8', sourceSlotStep: .25,
    relayPhys: { windward: 'S2', pin: '2M', lowerMid: '2M', east: '2M' },
    relayCopies: { windward: 1, pin: 1, lowerMid: 1, east: 1 } };
  const baseline = simulateScheduledBle(scenario, direct, { diagnose: true });
  assert.equal(baseline.received, 4);
  assert.equal(baseline.uncovered, 96);
  const stranded = simulateScheduledBle(scenario, star, { diagnose: true });
  assert.equal(stranded.cached.windward, 100);
  assert.equal(stranded.heldByRelay, 88);
  assert.equal(stranded.uncovered, 0);
  const receiver = stranded.failureDetails[0].relay.find(({from,to}) => from === 'windward' && to === 'rc');
  assert.equal(Math.round(receiver.distanceM), 1145);
  assert.equal(receiver.outcome, 'weak');
  assert.equal(Math.round(nominalBleRange({ power: 8, loss: 3, txHeight: .8, rxHeight: 6, phy: 'S8', marginDb: 3 })), 924);
});

test('The windward relay forwards actual decoded reports through a blocked channel', () => {
  const config = {...DEFAULTS, layout: 'ilcaMark', speed: 5};
  for (const blockedChannel of CHANNELS) {
    const direct = simulateScheduledBle(config, {...mesh, relays: []}, { blockedChannel });
    const relayed = simulateScheduledBle(config, mesh, { blockedChannel });
    assert.equal(relayed.received, 100);
    assert.ok(relayed.received >= direct.received);
    assert.ok(relayed.latestMs <= 1000);
  }
});

test('A silent boat and a switched-off relay are accounted for independently of the slot budget', () => {
  const scenario = { ...DEFAULTS, layout: 'ilcaStart', speed: 5 };
  const scheduled = simulateScheduledBle(scenario, mesh, { second: 7 });
  const dropout = simulateScheduledBle(scenario, mesh, { second: 7, offlineRelays: ['windward'], silentBoats: [12], diagnose: true });
  assert.equal(scheduled.received, 100);
  assert.equal(dropout.received, 99);
  assert.deepEqual(dropout.unsentBoatIds, [12]);
  assert.equal(dropout.uncovered, 0);
  assert.equal(dropout.heldByRelay, 0);
  assert.equal(dropout.cached.windward, undefined);
  assert.deepEqual(dropout.failureDetails, [{ boat: 12, source: [], relay: [] }]);
  assert.deepEqual(dropout.budget.relaySlots, scheduled.budget.relaySlots);
});

test('One-click design uses disjoint seeds and can select a taller antenna at the same sites', () => {
  const design = createBleAutoDesign(DEFAULTS, {}, (config, plan, { blockedChannel }) => {
    const pass = plan.sinks.length === 4 && plan.relays.length === 1 && plan.height >= 5
      && (plan.height >= 6 || blockedChannel === null);
    return { pass, received: pass ? config.boats : config.boats - 1 };
  });
  while (!design.tasks.next().done) {}
  const { result } = design.progress;
  assert.equal(result.plan.height, 6);
  assert.equal(result.interference.every(s => s.passed === s.total), true);
  assert.ok(result.profile.screeningSeeds.every(seed => !result.profile.independentSeeds.includes(seed)));
  assert.equal(result.schedule.boats.length, 100);
});
