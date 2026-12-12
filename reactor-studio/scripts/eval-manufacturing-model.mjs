import assert from "node:assert/strict";
import { DEVICE_IDS, sampleDemo, simulateDemo } from "../public/water-manufacturing-model.js";

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${expected}, received ${actual}`);
}

for (const device of DEVICE_IDS) {
  const reference = simulateDemo(device);
  assert.equal(reference.length, 101);
  assert.deepEqual(reference, simulateDemo(device, { harvestAt: 100 }));
  assert.deepEqual([...new Set(reference.map(f => f.phase))], [0, 1, 2, 3]);
  for (const harvestAt of [1, 8, 33, 34, 60, 99, 100]) {
    const frames = simulateDemo(device, { harvestAt });
    for (const frame of frames) {
      near(frame.vesselU + frame.collectedU, frame.producedU);
      near(frame.volumeL + frame.collectedL, frames[0].volumeL + frame.feedL);
      assert.ok(frame.volumeL >= 0 && frame.vesselU >= 0 && frame.collectedU >= 0);
      if (frame.volumeL) near(frame.titerUPerL * frame.volumeL, frame.vesselU);
      else assert.equal(frame.titerUPerL, null);
      if (frame.collectedL) near(frame.poolTiterUPerL * frame.collectedL, frame.collectedU);
      else assert.equal(frame.poolTiterUPerL, null);
      assert.ok(frame.activityPct >= 0 && frame.activityPct <= 100);
      assert.equal(frame.harvested, frame.progress >= harvestAt);
      if (frame.progress < harvestAt) {
        assert.deepEqual(frame, reference[frame.progress]);
        assert.ok(device === "distek" ? frame.volumeL >= .95 && frame.volumeL <= 2 : frame.volumeL === 7);
      } else {
        assert.equal(frame.phase, 3);
        assert.deepEqual({ ...frame, progress: harvestAt }, frames[harvestAt]);
      }
    }
    const last = frames.at(-1);
    if (device === "distek") {
      assert.ok(frames.slice(0, harvestAt).every(f => f.collectedL === 0 && f.collectedU === 0));
      near(last.volumeL, 0);
      near(last.collectedU, last.producedU);
      assert.equal(sampleDemo(device, frames, harvestAt-1).site, "vessel");
      assert.equal(sampleDemo(device, frames, harvestAt).site, "pool");
    } else {
      assert.ok(frames.every(f => f.volumeL === 7));
      assert.equal(sampleDemo(device, frames, 0).detection, "unavailable");
      assert.equal(sampleDemo(device, frames, 0).readingUPerL, null);
      if (harvestAt >= 34) {
        assert.equal(frames[34].retentionPct, 99.5);
        assert.ok(last.collectedL > 0 && last.collectedU > 0 && last.vesselU > 0);
        near(last.feedL, last.collectedL);
      }
    }
  }
  const sample = sampleDemo(device, reference, 60);
  assert.equal(sample.detection, "detected");
  assert.ok(sample.readingUPerL > 0);
  assert.deepEqual(sample, sampleDemo(device, reference, 60));
  assert.throws(() => sampleDemo(device, simulateDemo(device === "distek" ? "cytiva" : "distek"), 60));
  for (const invalid of [-1, 0, 101, 1.5, NaN, "60"]) {
    assert.throws(() => simulateDemo(device, { harvestAt: invalid }), RangeError);
  }
  console.log(`PASS ${device} — mass and volume closure, 7 harvest decisions, stages, sampled stream and deterministic replay`);
}
assert.equal(sampleDemo("distek", simulateDemo("distek"), 0).detection, "below-range");
assert.throws(() => simulateDemo("unknown"), RangeError);
