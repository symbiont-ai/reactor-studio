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
const claim = {
  plan:"How does waiting until 75% affect the receiver compared with 50%?",
  predicted:"more", evidence, earlyU:"24.2", lateU:"59.6", answer:"35.4", observed:"more", verdict:"supports"
};
function checkClaim(changes, expectedFeedback = null) {
  const attempt = {...claim, ...changes};
  const feedback = comparison.check(attempt);
  if (expectedFeedback) {
    assert.match(feedback, expectedFeedback);
    assert.equal(reasoningFor(comparison, attempt), null, "A rejected claim must keep the extension locked");
  } else {
    assert.equal(feedback, null);
    assert.deepEqual(reasoningFor(comparison, attempt), {automatic:true});
  }
}
checkClaim({});
checkClaim({evidence:[...second,...first]});
checkClaim({predicted:"same", verdict:"contradicts"});
checkClaim({plan:"  "}, /question/i);
checkClaim({predicted:""}, /predict/i);
checkClaim({evidence:first}, /two separate runs/i);
checkClaim({evidence:[first[1], second[1]]}, /two separate runs/i);
checkClaim({evidence:[...first,...pairAtStop(75,"first")]}, /two separate runs/i);
checkClaim({evidence:[...first,...pairAtStop(50,"second")]}, /two separate runs/i);
checkClaim({evidence:[...first,snapshot(75,{runId:"second"}),second[1]]}, /detectable/i);
for (const index of [0,1,2,3]) {
  const withPriorRecord = evidence.map((row, i) => i === index ? {...row, priorPlan:true} : row);
  checkClaim({evidence:withPriorRecord}, /two separate runs/i);
}
checkClaim({earlyU:"", lateU:"", observed:"", verdict:"", note:"I looked at the glass."}, /earlier stop/i);
checkClaim({earlyU:claim.lateU, lateU:claim.earlyU}, /earlier stop/i);
checkClaim({lateU:claim.earlyU}, /later stop/i);
checkClaim({answer:"35.44"}, /difference/i);
checkClaim({observed:"less", verdict:"contradicts", note:"The earlier transfer collected more than the later one."}, /cited amounts/i);
checkClaim({verdict:"contradicts"}, /prediction/i);
checkClaim({verdict:""}, /prediction/i);

// The student may capture more than two qualifying transfers or enter them backwards.
const extra = pairAtStop(90, "third");
const extraEvidence = [...second,...extra,...first];
assert.deepEqual(comparison.pair(extraEvidence), [first[1],extra[1]]);
checkClaim({evidence:extraEvidence}, /later stop/i);
const latestU = extra[1].collectedU.toFixed(1);
checkClaim({evidence:extraEvidence, lateU:latestU, answer:(Number(latestU) - Number(claim.earlyU)).toFixed(1)});

// These receiver fixtures exercise outcomes other than the increasing demo and
// the difference between the two displayed amounts versus unrounded internals.
function withUnits([open, closed], amount) {
  return [{...open, vesselU:amount}, {...closed, collectedU:amount}];
}
const tied = [...withUnits(first, 12.46), ...withUnits(second, 12.54)];
checkClaim({evidence:tied, earlyU:"12.5", lateU:"12.5", answer:"0.0", predicted:"same", observed:"same", verdict:"supports"});
checkClaim({evidence:tied, earlyU:"12.5", lateU:"12.5", answer:"0.1", observed:"more"}, /difference/i);
checkClaim({evidence:tied, earlyU:"12.5", lateU:"12.5", answer:"0", observed:"more"}, /cited amounts/i);
const falling = [...withUnits(first, 28.84), ...withUnits(second, 14.76)];
checkClaim({evidence:falling, earlyU:"28.8", lateU:"14.8", answer:"14.0", observed:"less", verdict:"contradicts"});
checkClaim({evidence:falling, earlyU:"28.8", lateU:"14.8", answer:"14.1", observed:"less", verdict:"contradicts"}, /difference/i);
const legacy = {completed:true, plan:claim.plan, evidence, answer:claim.answer, note:"The earlier transfer collected more."};
assert.match(comparison.check(legacy), /predict/i);
assert.equal(reasoningFor(comparison, legacy), null);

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
console.log("PASS six Distek lessons, including both receiver citations, displayed difference, measured direction, and verdict on a pre-run prediction.");
