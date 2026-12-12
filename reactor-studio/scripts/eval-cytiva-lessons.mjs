import assert from "node:assert/strict";
import {cytivaLessons} from "../public/water-cytiva-lessons.js";
import {reasoningFor} from "../public/water-lesson-reasoning.js";
import {simulateDemo, sampleDemo} from "../public/water-manufacturing-model.js";

const lessons = Object.fromEntries(cytivaLessons.map(lesson => [lesson.id, lesson]));
assert.deepEqual(cytivaLessons.map(row => row.level), ["Novice","Novice","Intermediate","Intermediate","Advanced","Advanced"]);
assert.equal(Object.keys(lessons).length, 6);
assert.equal(cytivaLessons.filter(row => row.capstone).length, 1);

function capture(progress, {runId = "A", stop = 100, sample = false} = {}) {
  const frames = simulateDemo("cytiva", {harvestAt:stop});
  return {...frames[progress], runId, sample:sample ? sampleDemo("cytiva",frames,progress) : null};
}

function expectCheck(id, evidence, answer, passes, note = "") {
  const result = lessons[id].check({evidence, answer:String(answer), note});
  if (passes) assert.equal(result, null, id + ": " + result);
  else assert.ok(typeof result === "string" && result.trim(), id + " should supply specific retry feedback");
}

for (const lesson of cytivaLessons) {
  assert.ok(lesson.brief && lesson.hint && lesson.objective && lesson.question && lesson.feedback);
  assert.ok(lesson.steps.length >= 2 && lesson.steps.length <= 4);
  assert.ok(Boolean(lesson.choices) !== Boolean(lesson.unit));
  expectCheck(lesson.id, [], lesson.choices?.[0] ?? 0, false, "Prediction and explanation");
}

const first = capture(45, {sample:true});
const later = capture(65, {sample:true});
const empty = capture(20, {sample:true});
const close = capture(65, {stop:65, sample:true});
const fieldDisplay = (value, digits = 1) => Number(value.toFixed(digits));

const flow = lessons["flow-paths"];
expectCheck(flow.id, [first, later], flow.choices[1], true);
expectCheck(flow.id, [later, first], flow.choices[1], true);
expectCheck(flow.id, [first, later], flow.choices[0], false);
expectCheck(flow.id, [first, first], flow.choices[1], false);
expectCheck(flow.id, [first, close], flow.choices[1], false);
expectCheck(flow.id, [first, {...later,runId:"B"}], flow.choices[1], false);

const timing = lessons["first-harvest-sample"];
expectCheck(timing.id, [empty, first], timing.choices[2], true);
expectCheck(timing.id, [empty, first], timing.choices[0], false);
expectCheck(timing.id, [empty, capture(45)], timing.choices[2], false);
expectCheck(timing.id, [capture(20), first], timing.choices[2], false);
expectCheck(timing.id, [empty, {...first,runId:"B"}], timing.choices[2], false);

const estimate = "pooled-inventory";
const expectedEstimate = (later.sample.readingUPerL * fieldDisplay(later.collectedL, 2)).toFixed(1);
expectCheck(estimate, [later, first], expectedEstimate, true);
expectCheck(estimate, [first, later], later.sample.readingUPerL * later.volumeL, false);
expectCheck(estimate, [first, capture(65)], expectedEstimate, false);
expectCheck(estimate, [first, {...later,sample:first.sample}], expectedEstimate, false);
expectCheck(estimate, [first, later], "", false);

const closure = "close-the-collection";
const expectedShare = (100 * fieldDisplay(close.collectedU) / (fieldDisplay(close.collectedU) + fieldDisplay(close.vesselU))).toFixed(1);
expectCheck(closure, [later, close], expectedShare, true);
expectCheck(closure, [first, close], expectedShare, false);
expectCheck(closure, [later, {...close,runId:"B"}], expectedShare, false);
expectCheck(closure, [later, close], 100, false);

const interval = "interval-concentration";
const intervalMean = ((fieldDisplay(later.collectedU) - fieldDisplay(first.collectedU)) /
  (fieldDisplay(later.collectedL,2) - fieldDisplay(first.collectedL,2))).toFixed(1);
expectCheck(interval, [later, first], intervalMean, true);
expectCheck(interval, [first, later], later.sample.readingUPerL, false);
expectCheck(interval, [first, {...later,runId:"B"}], intervalMean, false);
expectCheck(interval, [first, capture(46,{sample:true})], intervalMean, false);
expectCheck(interval, [first, capture(65)], intervalMean, false);

const investigation = lessons["stopping-rule"];
const earlyStop = capture(45, {stop:45, runId:"B", sample:true});
const lateStop = capture(70, {stop:70, runId:"A", sample:true});
const evidence = [lateStop, earlyStop];
const earlyU = earlyStop.collectedU.toFixed(1);
const lateU = lateStop.collectedU.toFixed(1);
const answer = (Number(lateU) - Number(earlyU)).toFixed(1);
const draft = {plan:"Will either stop reach 50 U?", target:"50", predicted:"late", evidence,
  earlyU, lateU, answer, stop:"late", observed:"late", verdict:"supports", note:""};
assert.deepEqual(investigation.pair(evidence), [earlyStop, lateStop]);
assert.deepEqual(investigation.pair([earlyStop, close, lateStop]), [earlyStop, lateStop]);
assert.match(investigation.check({plan:draft.plan, evidence, answer, note:"I guessed."}), /positive collection target/);
function accepted(changes) {
  const message = investigation.check({...draft, ...changes});
  assert.equal(message, null, JSON.stringify(changes) + ": " + message);
}
function retry(changes, expected) {
  const message = investigation.check({...draft, ...changes});
  assert.match(message ?? "", expected, JSON.stringify(changes));
}
accepted({});
accepted({predicted:"early", verdict:"contradicts"});
accepted({target:earlyU, stop:"early", predicted:"both", observed:"both"});
accepted({target:earlyU, stop:"late", predicted:"both", observed:"both"});
accepted({target:lateU});
accepted({target:"90", predicted:"neither", observed:"neither"});
accepted({target:"90", predicted:"late", observed:"neither", verdict:"contradicts"});
retry({target:"90", stop:"early", predicted:"neither", observed:"neither"}, /chosen stop/);
retry({plan:" "}, /question/);
retry({predicted:""}, /Predict/);
for (const invalid of ["", "0", "-1", "31.25", "5e1", "0x32", "Infinity", "three", "50 U"]) {
  retry({target:invalid}, /positive collection target/);
}
retry({evidence:[lateStop]}, /distinct runs/);
retry({evidence:[lateStop, {...earlyStop, runId:"A"}]}, /distinct runs/);
retry({evidence:[lateStop, capture(70,{stop:70,runId:"B",sample:true})]}, /distinct runs/);
retry({evidence:[first, earlyStop]}, /distinct runs/);
retry({evidence:[lateStop, capture(45,{stop:45,runId:"B"})]}, /distinct runs/);
retry({evidence:[lateStop, capture(20,{stop:20,runId:"B",sample:true})]}, /distinct runs/);
retry({evidence:[lateStop, {...earlyStop, priorPlan:true}]}, /distinct runs/);
retry({evidence:[lateStop, {...earlyStop, sample:{...earlyStop.sample, site:"vessel"}}]}, /distinct runs/);
retry({earlyU:"", lateU:"", stop:"", observed:"", verdict:"", note:"I guessed."}, /earlier sampled stop/);
retry({earlyU:lateU, lateU:earlyU}, /earlier sampled stop/);
retry({lateU:""}, /later sampled stop/);
retry({lateU:(Number(lateU) + 0.1).toFixed(1)}, /later sampled stop/);
retry({earlyU:earlyStop.sample.readingUPerL.toFixed(1)}, /earlier sampled stop/);
retry({answer:(Number(answer) - 0.1).toFixed(1)}, /Subtract/);
retry({answer:answer + " U"}, /Subtract/);
retry({stop:""}, /Choose one/);
retry({stop:"early"}, /chosen stop/);
retry({observed:"both"}, /each cited amount/);
retry({observed:""}, /each cited amount/);
retry({verdict:""}, /whether they agree/);
retry({verdict:"contradicts"}, /whether they agree/);
retry({predicted:"both"}, /whether they agree/);

// Check arithmetic using the actual rounded readouts at many learner-chosen points.
for (let progress = 35; progress <= 99; progress += 3) {
  const before = capture(34,{sample:true});
  const after = capture(progress,{sample:true});
  const stopped = capture(progress,{stop:progress,sample:true});
  const estimateFromScreen = (after.sample.readingUPerL * fieldDisplay(after.collectedL,2)).toFixed(1);
  expectCheck(estimate,[before,after],estimateFromScreen,true);
  const pool = fieldDisplay(stopped.collectedU);
  const vessel = fieldDisplay(stopped.vesselU);
  expectCheck(closure,[after,stopped],(100 * pool / (pool + vessel)).toFixed(1),true);
  if (after.collectedL - before.collectedL >= 1) {
    const observedMean = ((fieldDisplay(after.collectedU) - fieldDisplay(before.collectedU)) /
      (fieldDisplay(after.collectedL,2) - fieldDisplay(before.collectedL,2))).toFixed(1);
    expectCheck(interval,[before,after],observedMean,true);
  }
}
for (const [lesson, evidence, answer] of [
  [flow, [first, later], flow.choices[1]], [timing, [empty, first], timing.choices[2]]
]) {
  assert.equal(reasoningFor(lesson, {evidence, answer}).automatic, true);
  assert.equal(reasoningFor(lesson, {evidence:[], answer}), null);
}
assert.equal(reasoningFor(investigation, draft).automatic, true);
assert.equal(reasoningFor(investigation, {...draft, verdict:"contradicts"}), null);
for (const [lesson, evidence, answer, anchor, claim] of [
  [estimate, [later, capture(55, {sample:true}), first], expectedEstimate, later, "mixed-pool"],
  [closure, [close, later, capture(80, {stop:80})], expectedShare, close, "pool-share"],
  [interval, [later, first, capture(55, {sample:true})], intervalMean, later, "interval-mean"]
]) {
  const reasoning = reasoningFor(lessons[lesson], {evidence, answer});
  assert.ok(!reasoning.automatic);
  assert.ok(reasoning.accepts(anchor, claim));
  assert.ok(!reasoning.accepts(anchor, reasoning.choices.find(option => option.id !== claim).id));
  for (const row of evidence.filter(row => row !== anchor)) assert.ok(!reasoning.accepts(row, claim));
}
console.log("PASS six Cytiva lessons: evidence, independent runs, genuine pool sampling, unit checks, displayed-value rounding and capstone reasoning.");
