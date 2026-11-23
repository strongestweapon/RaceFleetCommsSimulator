import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate, loraScheduleBudget, loraTransmitPower, normalize } from '../engine.js';

const previous = JSON.parse(readFileSync(new URL('../lora-100-best-snapshot.json', import.meta.url)));
const verified = JSON.parse(readFileSync(new URL('../lora-100-reliability-2m.json', import.meta.url)));

test('Distance-based power and eight synchronized channels fix the saved start failure', () => {
  const before = evaluate({ ...previous.config, ...previous.validation.heldOut.firstFail }, 'lora').lora;
  assert.equal(before.fleet.rounds[0].received, 95);
  const config = normalize(verified.config);
  const { scene, lora } = evaluate(config, 'lora');
  assert.equal(config.channels, 8);
  assert.equal(lora.fleet.rounds[0].received, 100);
  assert.equal(lora.failures.interference, 0);
  const { slots, guardMs, airtimeMs, payloadBytes, fits } = loraScheduleBudget(config);
  assert.deepEqual({slots, guardMs, airtimeMs, payloadBytes, fits}, {slots:13, guardMs:2, airtimeMs:71.936, payloadBytes:30, fits:true});
  const rc = scene.nodes[config.boats];
  assert.ok(loraTransmitPower(config, { x: rc.x - 10, y: rc.y }, rc, 0) <
    loraTransmitPower(config, { x: rc.x - 500, y: rc.y }, rc, 0));
});

test('Two copies on separate channels count as one received report in each UTC second', () => {
  const config = { ...verified.config, boats: 20, channels:2, bw:500, duration:3, waveHeight:0, fade:0,
    channelSpacing:1, loraSchedule:{copies:2,clockErrorMs:1,overheadBytes:6,blockedChannel:1} };
  const { lora } = evaluate(config, 'lora');
  assert.deepEqual(lora.fleet.rounds.map(({sent,received}) => [sent,received]), [[20,20],[20,20],[20,20]]);
  assert.equal(lora.stats.radioTx, 120);
  assert.equal(lora.delivered, 60);
});
