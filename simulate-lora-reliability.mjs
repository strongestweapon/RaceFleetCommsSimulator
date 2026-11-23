import { readFileSync, writeFileSync } from 'node:fs';
import { evaluate, MODEL_VERSION } from './engine.js';
import { createLoraReliability } from './lora-reliability.js';

const [destination = 'lora-100-reliability-2m.json', waveText = '2'] = process.argv.slice(2);
const maxWave = Number(waveText);
if (!Number.isFinite(maxWave) || maxWave < 0 || maxWave > 3) throw new RangeError('maxWave must be between 0 and 3 m');
const previous = JSON.parse(readFileSync(new URL('./lora-100-best-snapshot.json', import.meta.url)));
const base = previous.config;
const { tasks, status, snapshot } = createLoraReliability(base, { maxWave, maxPower: base.power });
let lastChecked = -1;
while (!tasks.next().done) {
  if (status.checked % 10 === 0 && status.checked !== lastChecked) {
    lastChecked = status.checked;
    process.stderr.write(`Compared ${status.checked}/${status.eligible}; ${status.trials} one-second rounds\n`);
  }
}
const originalFailure = { ...previous.validation.heldOut.firstFail, duration: 1 };
const old = evaluate({ ...base, ...originalFailure }, 'lora', true).lora;
const winner = snapshot();
const newReplay = winner ? evaluate(winner.config, 'lora', true).lora : null;
const replay = { before: { ...old.fleet.rounds[0], failures: old.failures },
  ...(newReplay && { after: { ...newReplay.fleet.rounds[0], failures: newReplay.failures } }) };
const record = winner ? { id: `lora-100-stable-${maxWave}m-v1`, label: `LoRa 100척 · 파고 ${maxWave}m 검증`,
  savedAt: new Date().toISOString(), modelVersion: MODEL_VERSION, target: 'lora', ...winner, comparison: replay }
  : { modelVersion: MODEL_VERSION, maxWave, verified: false, result: status, comparison: replay };
writeFileSync(destination, JSON.stringify(record, null, 2) + '\n');
const result = status.result;
console.log(JSON.stringify({ maxWave, trials: status.trials, compared: status.checked,
  result: result && { config: result.config, budget: result.budget, screen: [result.screen.pass, result.screen.total],
    heldOut: [result.heldOut.pass, result.heldOut.total], crossCheck: [result.crossCheck.pass, result.crossCheck.total],
    rough: result.rough, interference: result.interference }, replay,
}, null, 2));
