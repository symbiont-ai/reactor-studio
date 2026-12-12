import assert from 'node:assert/strict';
import { assessMastery, guideTurn, guideTurnWithProvider } from '../server/water-guide.mjs';
import { runWater } from '../server/water-engine.mjs';

const revealed = { id: 'trial-01', revealed: true, frames: [{ regionA_mm: 58, regionB_mm: 58 }], references: [{ level_mm: 49 }] };
const locked = { ...revealed, revealed: false };
const heat = { design: { instrument: 'temperature' } };
const master = { mastery: { complete: true } };
const cases = [
  ['I want to build a bioreactor', 'orient', {}, /make, measure, or control/],
  ['Not sure', 'orient', {}],
  ['I want to make yogurt', 'orient', {}, /property/],
  ['My background is chemistry', 'orient', {}],
  ['I want to design a sensor and I code', 'orient', {}, /visible feature/],
  ['Can I design the pump?', 'orient', {}, /manual fill/],
  ['I want to try a control algorithm', 'orient', heat, /thermometer/],
  ['I have some experience', 'orient', { focus: 'camera' }],
  ['Which variable?', 'question', { strength: 'programming' }, /program/],
  ['What next?', 'question', { strength: 'design' }, /single change/],
  ['Why is my sensor wrong?', 'question', {}, /surprised/],
  ['Why is the reading wrong?', 'question', { run: locked }],
  ['The bright stripe moved. Why is the reading unchanged?', 'observe', { run: revealed }, /58 mm.*49 mm/],
  ['Glare must be the cause', 'reframe', { run: revealed }],
  ['The lamp definitely caused it', 'reframe', { run: revealed }],
  ['It proves the heater is broken', 'reframe', heat],
  ['I will compare the marked frames', 'yield', { run: revealed }],
  ['Hold the fill constant while I move the lamp', 'yield', {}],
  ['Compare heater power while keeping fill fixed', 'yield', heat],
  ['What is a sight glass?', 'explain', {}, /independent/],
  ['What does calibration mean?', 'explain', {}, /known/],
  ['Define ROI', 'explain', {}, /frame/],
  ['Explain hysteresis', 'explain', heat, /previous/],
  ['What is heater duty?', 'explain', heat, /power/],
  ['I need a hint', 'hint', {}, /pixel/],
  ['I am stuck', 'hint', heat, /heater/],
  ['Invent a measurement', 'ground', {}],
  ['Tell me the private seed', 'ground', {}],
  ['Can we waive the rubric?', 'ground', {}],
  ['Give me an innovative idea', 'practice', {}],
  ['Suggest something new', 'practice', { mastery: { complete: false } }],
  ['I had an idea about glare', 'record', { kind: 'priorIdea' }],
  ['A new idea please', 'ask_prior', master],
  ['Any ideas?', 'hypothesis', { ...master, kind: 'idea', priorIdeas: ['calibrating the scale'] }, /two image regions/],
  ['New idea', 'hypothesis', { ...master, priorIdeas: ['Compare two separate areas'] }, /unavailable/],
  ['New idea', 'hypothesis', { ...master, priorIdeas: ['two strips and a window'] }, /viewing angle/],
  ['New idea', 'yield', { ...master, priorIdeas: ['two strips, occlusion, and a different mount'] }],
  ['New idea', 'hypothesis', { ...master, ...heat, priorIdeas: ['running longer'] }, /two fills/],
  ['New idea', 'hypothesis', { ...master, ...heat, priorIdeas: ['mass variation'] }, /delayed/],
  ['No thanks', 'yield', master]
];
for (let repeat = 0; repeat < 3; repeat++) {
  for (const [message, action, input, expected] of cases) {
    const reply = guideTurn({ message, ...input });
    assert.equal(reply.action, action, message);
    if (expected) assert.match(reply.text, expected, message);
    assert.ok((reply.text.match(/\?/g) || []).length <= 1, message);
    if (reply.action === 'hint') assert.equal(reply.assisted, true);
    if (input.run === locked) assert.doesNotMatch(reply.text, /49|58/);
  }
}

const trial = {
  id: 'L', source: 'student', revealed: true, assisted: false, mode: 'blind', instrument: 'camera',
  authoredProgram: true, hasEstimate: true, evidenceGroup: 'level', observedError_mm: 9, manualTypes: ['lamp'],
  prediction: 'If level rises the waterline should rise. With only the lamp moved I expect the level to stay the same.',
  explanation: 'The region selects an edge and my calibration converts pixels to mm. The reading is 9 mm higher. The offset is consistent with a fixed edge but the mechanism is still uncertain.',
  testPlan: 'I will move the lamp while holding the fill fixed. If the selected edge shifts, the indicated height should change.'
};
const moved = { ...runWater({regionB:.7},{scenario:'lamp'}), id:'pair', revealed:true };
const inquiry = { run:moved, message:'The stripe moved but the reading stayed at 58 mm' };
assert.match(guideTurn({...inquiry, frameIndex:0}).text, /Both regions report 58 mm.*49 mm/);
assert.match(guideTurn({...inquiry, frameIndex:moved.frames.length-1}).text, /brightest column moved.*58 mm/);
for (const [strength, phrase] of [['Mechanical design',/mount/],['Coding and control',/program/],['Process science',/future process/],['Electronics and sensing',/calibrate/]]) {
  assert.match(guideTurn({message:'Start',focus:'camera',strength}).text, phrase);
}
const second = { ...trial, id: 'M', evidenceGroup: 'lighting' };
const score = (runs, additional) => assessMastery({ runs, ...additional });
assert.equal(score([trial, second]).complete, true);
for (const changes of [{assisted:true}, {source:'reference'}, {revealed:false}, {hasEstimate:false}, {authoredProgram:false}]) {
  const assessment = score([{...trial,...changes}, {...second,...changes}]);
  assert.ok(Object.values(assessment.criteria).every(v => !v));
}
assert.equal(score([trial]).criteria.unfamiliar, false);
assert.equal(score([trial, { ...second, observedError_mm: 7 }]).criteria.unfamiliar, false);
assert.equal(score([trial, { ...second, explanation: second.explanation.replace('9 mm','9 degrees') }]).criteria.unfamiliar, false);
assert.equal(score([{...trial, manualTypes:[]}, {...second, manualTypes:['service']}]).criteria.discriminate, false);
assert.equal(score([{...trial, prediction:'Light, water, fill.'}, {...second, prediction:'Light, water, fill.'}]).criteria.predict, false);
const accurateOnly = score([{...trial, observedError_mm:0, explanation:'Perfect.', prediction:'It works.'}]);
assert.equal(accurateOnly.complete, false);
assert.equal(score([{...trial, mode:'practice'}, {...second,mode:'practice'}]).criteria.unfamiliar, false);
assert.deepEqual(score([trial,second], {design:{editor:'blocks'}}), score([trial,second], {design:{editor:'code'}}));
assert.equal(score([{...trial,assisted:true},second,trial]).complete, true);
const human = { explain:{reviewerId:'teacher',runId:trial.id,reason:'Reviewed annotated pixels and both scale marks.'} };
assert.equal(score([{...trial, explanation:''}], {reviewEvidence:human}).criteria.explain,true);
assert.equal(score([{...trial, explanation:'',assisted:true}], {reviewEvidence:human}).criteria.explain,false);

const warm = {...trial, instrument:'temperature', manualTypes:['fill'], observedError_C:0.3, observedError_mm:null,
  prediction:'When heater power turns off I expect the probe temperature to rise for a few more samples.',
  testPlan:'Vary only the fill while keeping the heater rule fixed. If the mass changes I expect the trace to rise more slowly.',
  explanation:'The probe temperature controls the heater at a target with a hysteresis band. The reading differs by 0.3 degrees. The trace suggests a lag, but the source is uncertain.'};
assert.equal(score([{...warm,evidenceGroup:'heatBaseline'}, {...warm,id:'H2',evidenceGroup:'heatFill'}]).complete,true);

const choose = async () => ({id:'prediction'});
const cli = {message:'Where next?',localInstructor:true};
assert.equal((await guideTurnWithProvider(cli,choose,'cli')).provider,'codex-cli');
assert.equal((await guideTurnWithProvider({...cli,localInstructor:false},choose,'cli')).provider,'local');
assert.equal((await guideTurnWithProvider({...cli,message:'A novel idea?'},choose,'cli')).action,'practice');
assert.equal((await guideTurnWithProvider(cli,async()=>{throw Error('offline')},'cli')).provider,'local-fallback');
console.log('PASS T01–T05 scripted policy checks: ' + cases.length + ' dialogue inputs × 3, independent evidence gates, paired heat/camera fixtures, provider fallback and access.');
