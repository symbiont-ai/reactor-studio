import assert from "node:assert/strict";
import {distekLessons} from "../public/water-distek-lessons.js";
import {reasoningFor} from "../public/water-lesson-reasoning.js";
import {simulateDemo, sampleDemo} from "../public/water-manufacturing-model.js";

const reference = simulateDemo("distek");
function snapshot(progress, {runId = "first", stop, sample = false} = {}) {
  const frames = stop === undefined ? reference : simulateDemo("distek", {harvestAt:stop});
  return {runId, ...frames[progress], sample:sample ? sampleDemo("distek", frames, progress) : null};
}
function vesselSample(progress, runId = "first") {
  return snapshot(progress, {runId, sample:true});
}
function pairAtStop(progress, runId = "first") {
  return [vesselSample(progress, runId), snapshot(progress, {runId, stop:progress})];
}
function pass(lesson, evidence, answer, note = "") {
  assert.equal(lesson.check({evidence, answer, note}), null, lesson.id);
}
function retry(lesson, evidence, answer, note = "") {
  const feedback = lesson.check({evidence, answer, note});
  assert.ok(typeof feedback === "string" && feedback.length > 0, lesson.id + " should request a retry");
}

assert.deepEqual(distekLessons.map(lesson => lesson.level),
  ["Novice", "Novice", "Intermediate", "Intermediate", "Advanced", "Advanced"]);
assert.equal(new Set(distekLessons.map(lesson => lesson.id)).size, distekLessons.length);
assert.deepEqual(distekLessons.map(lesson => Boolean(lesson.capstone)), [false,false,false,false,false,true]);
for (const lesson of distekLessons) {
  retry(lesson, [], lesson.choices?.[0] ?? "0", "A prediction.");
  assert.ok(lesson.steps.length >= 2 && lesson.steps.length <= 4);
  for (const field of ["title","objective","brief","hint","question","feedback"]) assert.ok(lesson[field]);
  assert.ok(Boolean(lesson.choices) !== Boolean(lesson.unit));
}

const [trace, lowSample, inventory, transfer, proxy, comparison] = distekLessons;
pass(trace, [snapshot(50)], "In the liquid inside the glass vessel");
retry(trace, [snapshot(20)], trace.choices[1]);
retry(trace, [snapshot(50, {stop:50})], trace.choices[1]);
retry(trace, [snapshot(50)], trace.choices[2]);

const early = vesselSample(16);
const later = vesselSample(50);
pass(lowSample, [early, later], lowSample.choices[2]);
pass(lowSample, [later, early], lowSample.choices[2]);  // The slider can run backwards.
retry(lowSample, [early, later], lowSample.choices[0]);
retry(lowSample, [early, vesselSample(50,"another")], lowSample.choices[2]);
retry(lowSample, [early, snapshot(50)], lowSample.choices[2]);
retry(lowSample, [early, snapshot(50, {stop:50, sample:true})], lowSample.choices[2]);
retry(lowSample, [early, {...later, sample:{...later.sample, progress:49}}], lowSample.choices[2]);

for (const progress of [34,50,63,83,96]) {
  const frame = vesselSample(progress);
  const estimate = frame.sample.readingUPerL * Number(frame.volumeL.toFixed(2));
  pass(inventory, [frame], estimate.toFixed(1));
  pass(inventory, [frame], (frame.sample.readingUPerL * frame.volumeL).toFixed(1));
  retry(inventory, [frame], String(frame.sample.readingUPerL * 2));
}
for (const bad of ["", " ", "units", "Infinity", null]) retry(inventory, [later], bad);
retry(inventory, [snapshot(50)], "23.7");
retry(inventory, [early], "0.2");

const first = pairAtStop(50);
const second = pairAtStop(75, "second");
pass(transfer, first, transfer.choices[0]);
retry(transfer, first, transfer.choices[2]);
retry(transfer, [first[1]], transfer.choices[0]);
retry(transfer, [vesselSample(49),first[1]], transfer.choices[0]);
retry(transfer, [vesselSample(50,"other"),first[1]], transfer.choices[0]);

const steady = [vesselSample(83), vesselSample(97)];
pass(proxy, steady, proxy.choices[1]);
pass(proxy, [vesselSample(20), vesselSample(30)], proxy.choices[1]);  // An independent valid investigation.
retry(proxy, steady, proxy.choices[0]);
retry(proxy, [later,vesselSample(75)], proxy.choices[1]);
retry(proxy, [steady[0],vesselSample(97,"different")], proxy.choices[1]);
retry(proxy, [steady[0],steady[0]], proxy.choices[1]);
retry(proxy, [steady[0],snapshot(97)], proxy.choices[1]);

const evidence = [...first,...second];
const note = "The later receiver held more units. Both simulated batches used the same source trajectory.";
const difference = (Number(second[1].collectedU.toFixed(1)) - Number(first[1].collectedU.toFixed(1))).toFixed(1);
pass(comparison, evidence, difference, note);
pass(comparison, [...second,...first], difference, note);
retry(comparison, evidence, difference, " ");
retry(comparison, evidence, "0", note);
retry(comparison, [first[1], second[1]], difference, note);
retry(comparison, [...first,...pairAtStop(75,"first")], difference, note);
retry(comparison, [...first,...pairAtStop(50,"second")], "0", note);
retry(comparison, [...first,snapshot(75,{runId:"second"}),second[1]], difference, note);

// An interpretation with its required captures already demonstrates reasoning.
for (const [lesson, rows, answer] of [
  [trace, [snapshot(50)], trace.choices[1]], [lowSample, [early, later], lowSample.choices[2]],
  [transfer, first, transfer.choices[0]], [proxy, steady, proxy.choices[1]]
]) {
  assert.equal(reasoningFor(lesson, {evidence:rows, answer}).automatic, true);
  assert.equal(reasoningFor(lesson, {evidence:[], answer}), null);
}
const otherSample = vesselSample(75);
const estimate = (later.sample.readingUPerL * later.volumeL).toFixed(1);
const explainEstimate = reasoningFor(inventory, {evidence:[later, otherSample], answer:estimate});
assert.ok(!explainEstimate.automatic);
assert.ok(explainEstimate.accepts(later, "working-volume"));
assert.ok(!explainEstimate.accepts(otherSample, "working-volume"));
assert.ok(!explainEstimate.accepts(later, "nominal-volume"));
assert.ok(!explainEstimate.accepts({...later}, "working-volume"));
const extra = pairAtStop(90, "third");
const report = {evidence:[...evidence, ...extra], answer:difference, plan:"Will the later harvest yield more?", note:"I guessed."};
const explainHarvest = reasoningFor(comparison, report);
assert.ok(!explainHarvest.automatic);
assert.ok(explainHarvest.accepts(second[1], "more"));
for (const bad of [first[1], second[0], extra[1]]) assert.ok(!explainHarvest.accepts(bad, "more"));
assert.ok(!explainHarvest.accepts(second[1], "less"));
assert.equal(reasoningFor(comparison, {...report, plan:""}), null);
console.log("PASS six Distek lessons: live-model evidence, distinct sample sites, matched transfers, rounded calculations, two-run capstone and targeted retries.");
