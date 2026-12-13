import assert from "node:assert/strict";
import { BUDGET, HOURS, measure, simulateLighting } from "../public/water-algae-model.js";

const design = {depth: 40, position: "middle", dual: false};
const paired = {...design, dual: true};
const rule = {threshold: 0.55, low: 35, high: 60};
const baseline = measure({...design, led: 100, biomass: 0.4});
const dim = measure({...design, led: 60, biomass: 0.4});
const dense = measure({...design, led: 100, biomass: 0.8});

assert.equal(baseline.transmitted, 60);
assert.equal(dim.transmitted, dense.transmitted);
assert.equal(dim.estimate, dense.estimate);
assert.equal(dim.reference, baseline.reference);
assert.notEqual(dim.reference, dense.reference);
assert.equal(measure({...paired, led: 60, biomass: 0.4}).estimate, dim.reference);
assert.equal(measure({...paired, led: 100, biomass: 0.8}).estimate, dense.reference);
assert.equal(measure({...paired, led: 0, biomass: 0.4}).estimate, null);
assert.equal(measure({...paired, led: 1, biomass: 0.8}).estimate, null);
assert.equal(measure({...paired, led: 100, biomass: 0}).estimate, 0);
for (const position of ["upper", "middle", "lower"]) {
  for (const depth of [20, 40, 60]) {
    const sample = measure({...paired, position, depth, led: 60, biomass: 0.4});
    assert.equal(sample.estimate, 0.4);
    assert.equal(sample.reference, 0.4);
    assert.equal(sample.incident === dim.incident, position === "middle");
    const expected = sample.incident * 0.6 ** (depth / 40);
    assert.ok(Math.abs(sample.transmitted - expected) < 0.00051);
  }
}
console.log("PASS single-detector ambiguity, independent sample, paired calibration, depth and position");

// The two sensors see the same panel and command at hour 0. Only their
// estimates differ, so a different hour 1 command demonstrates real feedback.
const singleRun = simulateLighting(design, rule);
const pairedRun = simulateLighting(paired, rule);
assert.equal(singleRun.frames[1].biomass, pairedRun.frames[1].biomass);
assert.equal(singleRun.frames[1].led, rule.high);
assert.equal(pairedRun.frames[1].led, rule.low);
assert.equal(pairedRun.frames.find(f => f.led === rule.high).hour, 6);
assert.equal(pairedRun.energy, 57);
assert.equal(pairedRun.cutoffHour, null);
assert.ok(pairedRun.finalBiomass > singleRun.finalBiomass);
assert.deepEqual(simulateLighting(paired, rule), pairedRun);
assert.equal(simulateLighting({...paired, position: "upper"}, rule).finalBiomass, pairedRun.finalBiomass);
assert.equal(simulateLighting(paired, {...rule, threshold: 0.4}).frames[1].led, rule.high);
console.log("PASS previous-measurement switching, deterministic feedback and no access to reference truth");

for (const setting of [10, 35, 50, 75, 90, 100]) {
  const run = simulateLighting(paired, {...rule, low: setting, high: setting});
  const watts = setting / 10;
  assert.equal(run.frames.length, HOURS + 1);
  assert.equal(run.energy, Math.min(BUDGET, watts * HOURS));
  assert.equal(run.cutoffHour, watts * HOURS > BUDGET ? BUDGET / watts : null);
  assert.equal(run.gain, run.finalBiomass - run.frames[0].biomass);
  for (const frame of run.frames) {
    assert.equal(frame.energy, Math.min(BUDGET, watts * frame.hour));
    if (run.cutoffHour !== null && frame.hour >= run.cutoffHour) {
      assert.equal(frame.led, 0);
      assert.equal(frame.estimate, null);
      assert.equal(frame.biomass, run.finalBiomass);
    }
  }
}
// At 90% the budget covers six full hours and two thirds of the seventh.
const partial = simulateLighting(paired, {...rule, low: 90, high: 90});
const before = partial.frames[6];
const opticalDepth = -Math.log(0.6) * before.biomass / 0.4;
const light = 90 * (1 - Math.exp(-opticalDepth)) / opticalDepth;
const wholeHourGain = before.biomass * 0.14 * light / (light + 28);
assert.ok(Math.abs(partial.gain + 0.4 - before.biomass - wholeHourGain * 2 / 3) < 1e-9);
console.log("PASS energy accounting, partial-hour cutoff, end-of-run boundary and dark samples");

for (const invalid of [{depth: 19}, {position: "corner"}, {dual: "false"}, {biomass: NaN}, {led: 101}]) {
  assert.throws(() => measure({...design, led: 100, biomass: 0.4, ...invalid}));
}
for (const invalid of [{low: 11}, {high: 105}, {low: 80}, {threshold: 0.69}, {threshold: Infinity}]) {
  assert.throws(() => simulateLighting(paired, {...rule, ...invalid}), RangeError);
}
console.log("PASS invalid sensor and controller inputs rejected");
