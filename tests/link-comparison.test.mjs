import test from 'node:test';
import assert from 'node:assert/strict';
import { bleAirtime, compareLinks, comparisonSettings, offeredKbps, schedulablePlans,
  sx1262Airtime, sx1280Airtime, waterPathLoss } from '../link-comparison.js';

const near = (x, y, tolerance = 1e-8) => assert.ok(Math.abs(x - y) <= tolerance, `expected ${x} around ${y}`);
const defaultConfig = comparisonSettings();

test('application rate only counts unique payload bytes', () => {
  near(offeredKbps(30, 24, 1), 5.76);
  near(offeredKbps(100, 24, 1), 19.2);
  near(offeredKbps(100, 24, 5), 96);
});

test('LoRa time matches datasheet symbol counts for explicit CRC frames', () => {
  // 32 bytes, SF6: 12 + 6.25 + 8 + 12×5 = 86.25 symbols.
  near(sx1262Airtime(6, 125, 32), 44.16);
  near(sx1280Airtime(6, 812.5, 32), 6.793846153846154);
  // SX1280 SF11 uses 36 bits per coded block. 256+16-44+8+20=256 bits, 8 blocks.
  near(sx1280Airtime(11, 1625, 32), 80.97476923076923);
  // Current IDF firmware uses implicit 24B, preamble 8, 500 kHz and SF7.
  near(sx1262Airtime(7, 500, 24, { implicit: true, preamble: 8 }), 14.144);
});

test('BLE Core packet timing includes separate Coded block and coding factor', () => {
  near(bleAirtime('1M', 54), 0.512);
  near(bleAirtime('S2', 54), 1.326);
  near(bleAirtime('S8', 54), 4.176);
});

test('two-ray at far distance uses no extra frequency advantage', () => {
  near(waterPathLoss(2000, 922, 1, 2, 'surface'), 126.02059991327963);
  near(waterPathLoss(2000, 2440, 1, 2, 'surface'), 126.02059991327963);
  near(waterPathLoss(2000, 2440, 1, 2, 'free') - waterPathLoss(2000, 922, 1, 2, 'free'), 8.453073124, 0.01);
});

test('capacity uses SX1302 channels, per-device LBT off time and BLE radio-count limit', () => {
  const plans = schedulablePlans({ ...defaultConfig, lbtBusy: 10 }, 'sub', 100, 1);
  const eight = plans.find(p => p.lanes === 8 && p.sf === 6);
  assert.ok(eight);
  assert.equal(eight.powers[7].eirp, 10);
  assert.ok(eight.powers[0].eirp <= 10 * Math.log10(25));
  assert.deepEqual(eight.frequencies, [922.1, 922.3, 922.5, 922.7, 922.9, 923.1, 923.3, 921.9]);
  assert.equal(eight.ccaMs, 5);
  assert.equal(eight.retryCca, 20);
  near(eight.busy, 0.01);
  assert.ok(plans.every(p => p.span <= p.budget));
  assert.equal(schedulablePlans(defaultConfig, 'ble', 30, 1).length, 0);
  assert.equal(schedulablePlans({ ...defaultConfig, bleRadios: 9 }, 'coded', 30, 1).length, 0);
  const gatt = schedulablePlans({ ...defaultConfig, bleRadios: 10 }, 'coded', 30, 1);
  assert.ok(gatt.every(p => p.lanes === 10 && p.hardwareCount === 10 && p.channels === 37 && p.round <= p.interval));
  assert.ok(gatt.length > 0);
});

test('equal-EIRP uses the same radiated power and suppresses unreachable settings', () => {
  const config = { ...defaultConfig, saveMode: 'equal', equalEirp: 6 };
  for (const id of ['sub', 'css', 'ble', 'coded']) {
    const plans = schedulablePlans(config, id, 1, 1);
    assert.ok(plans.length);
    for (const p of plans.flatMap(x => x.powers)) near(p.eirp, 6);
  }
  const cs = schedulablePlans({ ...config, equalEirp: 8 }, 'css', 1, 1);
  assert.ok(cs.every(p => p.bw === 1625));
});

test('per-boat deadline and bottleneck separate range from capacity', () => {
  const { summaries, antennaSweep, charts } = compareLinks();
  const { sub, css, ble, coded } = summaries;
  assert.equal(sub.atRange.status, 'link');
  assert.ok(sub.atRange.mean > 0.99 && sub.atRange.worst < 0.99);
  assert.equal(sub.byFleet[30].rates[0].atReference, 'pass');
  assert.ok(sub.range.meters > css.range.meters);
  assert.equal(ble.atRange.status, 'capacity');
  assert.equal(coded.atRange.status, 'capacity');
  assert.ok(coded.singleRange.meters > ble.singleRange.meters);
  assert.ok(charts.ble.every(p => p.kbps === null));
  assert.ok(antennaSweep.every((row, i) => !i || row.meters <= antennaSweep[i - 1].meters));
});

test('seeded simulator distinguishes report copies, front outages and deadline delivery', () => {
  const config = { boats: 30, distance: 500, speed: 0, collision: 2, target: 99.5, lbtBusy: 3, sigma: 0, frontReconnect: 60,
    frontOutage: 0.05, seed: 55 };
  const first = compareLinks(config, { seeds: 2, seconds: 60 }).summaries.sub;
  const second = compareLinks(config, { seeds: 2, seconds: 60 }).summaries.sub;
  assert.ok(first.atRange.plan.attempts > 1);
  assert.deepEqual(first.validation, second.validation);
  assert.ok(first.validation.observed.duplicates > 0);
  assert.ok(first.validation.received <= 3600);
  assert.equal(first.validation.observationsPerBoat, 120);
  assert.ok(first.validation.seeds.every(s => s.p95 <= 1000));
  assert.ok(first.atRange.boats.every(b => b.p95 <= 1000));
  assert.ok(first.atRange.boats.every(b => Math.abs(b.probability + b.weak + b.collision + b.busy + b.upstream - 1) < 1e-8));
});
