import test from 'node:test';
import assert from 'node:assert/strict';
import { createBleAreaDesign } from '../ble-area-design.js';
import { DEFAULTS, makeScene, nodeState } from '../engine.js';

test('Area sizes constrain boat positions and are validated before scheduling', () => {
  assert.throws(() => createBleAreaDesign(DEFAULTS, { length: 1100, width: 0 }), RangeError);
  const { progress } = createBleAreaDesign(DEFAULTS, { length: 3000, width: 500 });
  const bounds = progress.area;
  const config = { ...DEFAULTS, layout: 'ilcaBeat', speed: 5, courseBounds: bounds };
  const scene = makeScene(config);
  assert.ok(scene.windward.y > DEFAULTS.legLength);
  for (const boat of scene.nodes) {
    const position = nodeState(config, boat, 8);
    assert.ok(Math.abs(position.x) <= 250 && bounds.minY <= position.y && position.y <= bounds.maxY);
  }
});

test('The normal minimum and single-relay failure minimum require all reports before the deadline', () => {
  const { tasks, progress } = createBleAreaDesign({ ...DEFAULTS, payload: 16, receiverHeight: 8 },
    { length: 300, width: 200 }, (_scenario, plan, { offlineRelays }) => {
      const pass = plan.relays.length > offlineRelays.length;
      return { received: pass ? 100 : 99, pass, uncovered: pass ? 0 : 1, heldByRelay: 0 };
    });
  while (!tasks.next().done) {}
  assert.equal(progress.normalMinimum.plan.relays.length, 1);
  assert.equal(progress.resilientMinimum.plan.relays.length, 2);
  assert.equal(progress.normalMinimum.faults[0].minReceived, 99);
  assert.equal(progress.result.faults.length, 2);
  assert.ok(progress.result.budget.totalMs <= 1000);
  assert.ok(progress.result.sites.every(site => Math.abs(site.x) <= 100));
});
