import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, evaluate } from '../engine.js';
import { createRadioValidation, planRadioValidation } from '../radio-validation.js';

const fixedRadio = { channels: { min: 4, max: 4 }, sf: { min: 7, max: 7 }, bw: { min: 250, max: 250 } };

test('LoRa validation applies the same scenarios to candidates and reserves different seeds', () => {
  const plan = planRadioValidation('lora', { ...DEFAULTS, hz: 5, mac: 'aloha', seed: 0xffffffff });
  assert.equal(plan.base.hz, 1);
  assert.equal(plan.base.mac, 'tdma');
  assert.equal(plan.total, 72);
  assert.ok(plan.candidates.length > 0 && plan.candidates.length < plan.total);
  assert.ok(plan.candidates.every(c => c.airtimeMs + plan.guardMs <= c.slotMs));
  assert.deepEqual([plan.candidates[0].config.channels, plan.candidates[0].config.sf, plan.candidates[0].config.bw], [4, 7, 250]);
  assert.equal(plan.screen.length, 60);
  assert.equal(plan.holdout.length, 60);
  assert.deepEqual(plan.screen.map(({seed, ...scenario}) => scenario), plan.holdout.map(({seed, ...scenario}) => scenario));
  assert.ok(plan.profile.screeningSeeds.every(seed => !plan.profile.holdoutSeeds.includes(seed)));
  const alternate = planRadioValidation('lora', DEFAULTS, fixedRadio, {maxWave: 0, timing: 'all'});
  assert.equal(alternate.candidates.length, 1);
  assert.equal(alternate.screen.length, 30);
  assert.deepEqual(alternate.profile.waveHeights, [0]);
});

test('A candidate with a late holdout failure never becomes a snapshot', () => {
  const plan = planRadioValidation('lora', {...DEFAULTS, boats: 10}, fixedRadio, {maxWave: 0});
  const samples = [];
  const validation = createRadioValidation(plan, config => {
    samples.push(config.seed);
    const received = samples.length === plan.screen.length + plan.holdout.length ? 9 : 10;
    return { lora: { capped: false, fleet: {target: 10, complete: received === 10 ? 1 : 0, rounds: [{received}]},
      missingTimely: 10 - received, longestTimelyGap: 1, latency95: .1, pdr: received / 10 } };
  });
  while (!validation.tasks.next().done) {}
  assert.deepEqual(samples, [...plan.screen, ...plan.holdout].map(scenario => scenario.seed));
  assert.equal(validation.status.shortlisted, 1);
  assert.equal(validation.status.passed, 0);
  assert.equal(validation.status.firstFailure.received, 9);
  assert.equal(validation.snapshot(false), null);
});

test('Only a fully passing candidate can win, with worst-case P95 prioritized', () => {
  const plan = planRadioValidation('lora', {...DEFAULTS, boats: 10}, {...fixedRadio, bw: {min: 250, max: 500}}, {maxWave: 0});
  const validation = createRadioValidation(plan, config => ({
    lora: { capped: false, fleet: {target: 10, complete: 1, rounds: [{received: 10}]},
      missingTimely: 0, pdr: 1, longestTimelyGap: config.bw === 500 ? .98 : .8,
      latency95: config.bw === 500 ? .25 : .4 },
  }));
  while (!validation.tasks.next().done) {}
  assert.equal(validation.status.passed, 2);
  assert.equal(validation.snapshot(false).config.bw, 500);
});

test('A fully validated snapshot replays its representative case with all boats received', () => {
  const plan = planRadioValidation('lora', {...DEFAULTS, boats: 10, power: 20, loss: 0, fade: 0, jitter: 0}, fixedRadio, {maxWave: 0});
  const validation = createRadioValidation(plan);
  while (validation.status.rechecked === 0) {
    const step = validation.tasks.next();
    assert.equal(step.done, false);
    if (!validation.status.rechecked) assert.equal(validation.snapshot(true), null);
  }
  const snapshot = validation.snapshot(true);
  assert.ok(snapshot.validation.stopped);
  assert.equal(snapshot.validation.heldOut.pass, 20);
  assert.equal(evaluate(snapshot.config, 'lora').lora.fleet.rounds[0].received, 10);
  assert.equal(validation.tasks.next().done, true);
});

test('BLE validation explores the relay and scan settings with no LoRa slot filter', () => {
  const plan = planRadioValidation('ble', {...DEFAULTS, sf: 12, bw: 125, mac: 'aloha', hz: 5});
  assert.equal(plan.total, 780);
  assert.equal(plan.candidates.length, plan.total);
  assert.equal(plan.base.hz, 1);
  assert.equal(plan.base.mac, 'aloha');
  assert.deepEqual(plan.candidates[0].settings, {relays: 15, ttl: 3, repeats: 1, scan: 100});
  const fixed = { relays: {min: 0, max: 0}, ttl: {min: 0, max: 0}, repeats: {min: 1, max: 2}, scan: {min: 75, max: 100} };
  const alternate = planRadioValidation('ble', DEFAULTS, fixed, {maxWave: 0, timing: 'distributed'});
  assert.equal(alternate.candidates.length, 4);
  assert.equal(alternate.screen.length, 10);
  assert.deepEqual(alternate.profile.timings, ['default']);
});

test('A BLE winner preserves its radio settings and validation counts in the snapshot', () => {
  const fixed = { relays: {min: 0, max: 0}, ttl: {min: 0, max: 0}, repeats: {min: 1, max: 1}, scan: {min: 100, max: 100} };
  const plan = planRadioValidation('ble', {...DEFAULTS, boats: 10}, fixed, {maxWave: 0, timing: 'distributed'});
  const validation = createRadioValidation(plan, () => ({
    ble: { capped: false, fleet: {target: 10, complete: 1, rounds: [{received: 10}]},
      missingTimely: 0, pdr: 1, longestTimelyGap: .99, latency95: .03 },
  }));
  while (!validation.tasks.next().done) {}
  const snapshot = validation.snapshot(false);
  assert.equal(validation.status.passed, 1);
  assert.equal(snapshot.validation.heldOut.pass, 10);
  assert.equal(snapshot.config.relays, 0);
  assert.equal(snapshot.config.scan, 100);
  assert.equal(snapshot.validation.slotMs, undefined);
});
