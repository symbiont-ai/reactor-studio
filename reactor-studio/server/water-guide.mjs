// The policy consumes released observations and the student's own words. Grading
// evidence is evaluated separately, server-side, before any tutor turn.
import { selectGuideCard } from './cli-guide.mjs';

const criteria = ['explain', 'predict', 'unfamiliar', 'discriminate'];
const words = value => typeof value === 'string' ? value.trim().slice(0, 3000) : '';
const mentionsTest = text => /\b(compare|check|inspect|align|overlay|replay|measure|hold|move|change|vary|switch|repeat|keep|annotate|mark)\b/i.test(text);
const namesObservable = text => /\b(frames?|marks?|pixels?|waterline|readings?|level|temperatures?|heater|power|trace|stripe|edge|overshoot|mount|reference|light|lamp)\b/i.test(text);
const controlledTest = text => mentionsTest(text) && namesObservable(text) && /\b(while|only|constant|fixed|unchanged|same|before and after|before.*after|keep|hold)\b/i.test(text);
const conditional = text => /\b(if|when|expect|predict|will|should|would)\b/i.test(text);
const opticalMechanism = text => /\b(edge|meniscus|waterline|contrast|bright|gradient)\b/i.test(text) && /\b(scale|calibrat\w*|known fills?|mm per pixel|pixel.*mm)\b/i.test(text) && /\b(region|strip|mount|camera position|threshold|pixels?)\b/i.test(text);
const heatMechanism = text => /\b(probe|thermometer|measured temperature)\b/i.test(text) && /\b(threshold|band|hysteresis|setpoint|target)\b/i.test(text) && /\b(heater|switch|duty|power)\b/i.test(text);

function groundedError(text, magnitude, heat) {
  if (!Number.isFinite(magnitude)) return false;
  const units = heat ? /([-+]?\d+(?:\.\d+)?)\s*(?:°\s*C|degrees?(?: Celsius)?)\b/gi :
    /([-+]?\d+(?:\.\d+)?)\s*(?:mm|millimet(?:er|re)s?)\b/gi;
  const clauses = text.split(/[;!?\n]|\.(?:\s|$)/);
  return clauses.some(clause => /\b(error|off|differ\w*|gap|offset|higher|lower|above|below|apart|disagree\w*)\b/i.test(clause)
    && [...clause.matchAll(units)].some(match => Math.abs(Math.abs(Number(match[1])) - Math.abs(magnitude)) <= 0.11));
}

export function assessMastery({ design = {}, runs = [], reviewEvidence = {} } = {}) {
  const evidence = Object.fromEntries(criteria.map(name => [name, []]));
  const transfer = new Map();
  for (const run of runs) {
    if (!run.id || run.assisted || run.source === 'reference' || run.authoredProgram === false || !run.revealed || run.hasEstimate === false) continue;
    const explanation = [run.explanation, run.observation, run.reason].map(words).join(' ');
    const plan = [run.testPlan, run.question, run.prediction].map(words).join(' ');
    const prediction = words(run.prediction);
    const heat = (run.instrument || design.instrument) === 'temperature';
    if ((heat ? heatMechanism : opticalMechanism)(explanation)) evidence.explain.push(run.id);
    const expectedResponse = /\b(ris\w*|increas\w*|fall\w*|drop\w*|chang\w*|stay\w*|unchanged|steady|lag\w*|higher|lower|warm\w*|cool\w*|on|off|same)\b/i.test(prediction);
    if (expectedResponse && conditional(prediction) && namesObservable(prediction) &&
        (heat ? /\b(switch|power|fill|heater)\b/i : /\b(level|fill|water)\b/i).test(prediction) &&
        (heat || /\b(light|lamp|reflection|glare)\b/i.test(prediction))) evidence.predict.push(run.id);
    const blind = ['blind', 'challenge', 'assessed'].includes(run.mode);
    if (!blind) continue;
    const grounded = groundedError(explanation, heat ? run.observedError_C : run.observedError_mm, heat);
    if (run.evidenceGroup && grounded) transfer.set(run.evidenceGroup, run.id);
    const moved = (run.manualTypes || []).some(type => ({
      lamp: /\b(lamp|light|glare|stripe)\b/i, fill: /\b(fill|water|mass|volume)\b/i,
      service: /\b(service|mount|reseat|repair)\b/i
    })[type]?.test(plan));
    if (moved && controlledTest(plan) && conditional(plan) && namesObservable(explanation) &&
        /\b(supports?|uncertain|could|consistent|weakens?|rules? out|cannot|can't|inconclusive|doesn't prove|suggests?)\b/i.test(explanation) &&
        grounded) evidence.discriminate.push(run.id);
  }
  if (transfer.has('level') && transfer.has('lighting')) evidence.unfamiliar.push(transfer.get('level'), transfer.get('lighting'));
  if (transfer.has('heatBaseline') && transfer.has('heatFill')) evidence.unfamiliar.push(transfer.get('heatBaseline'), transfer.get('heatFill'));
  for (const name of criteria) {
    const review = reviewEvidence?.[name];
    if (review?.reviewerId && words(review.reason) && Array.isArray(runs) &&
        runs.some(run => run.id === review.runId && run.revealed && !run.assisted && run.source !== 'reference' && run.hasEstimate !== false)) evidence[name].push(review.runId);
    evidence[name] = [...new Set(evidence[name])];
  }
  const passed = Object.fromEntries(criteria.map(name => [name, evidence[name].length > 0]));
  const needs = criteria.filter(name => !passed[name]);
  return { complete: needs.length === 0, criteria: passed, evidence, needs };
}

const extensionIdeas = {
  camera: [
    { seen: /two|second|region|strip|patch|consensus|disagree|separate areas/i, text: 'One hypothesis is that disagreement between two image regions sometimes flags a bad reading. A trial in which both regions agree and both miss the reference would weaken it. Would that be new to you?' },
    { seen: /occlu|visib|hidden|window|unavailable|confidence/i, text: 'One hypothesis is that reporting “unavailable” when the surface leaves the viewing window reduces false confidence. Compare visible and hidden intervals. Losing as many good readings as bad ones would weaken the idea. Is that worth testing?' },
    { seen: /pose|mount|angle|position/i, text: 'A small change in viewing angle might change a persistent offset. Keep the fill fixed and compare two mount positions. An unchanged error would weaken that explanation. Is this new to your investigation?' }
  ],
  temperature: [
    { seen: /fill|mass|volume/i, text: 'A switching rule that works at one fill might overshoot at another. Compare the same rule on two fills. Similar overshoot and settling time would weaken that hypothesis. Would you like to try it?' },
    { seen: /delay|lag|probe/i, text: 'A delayed temperature sample might prolong heating after the liquid reaches its target. Compare aligned power and temperature traces. Unchanged switching times would weaken that explanation. Is that idea new to you?' }
  ]
};
const result = (action, text, evidenceIds = [], assisted = false) => ({ action, text, evidenceIds, assisted });
const definitions = [
  [/\bsight glass\b/i, 'The sight glass is an independent teaching instrument showing liquid height against a scale. In an assessed trial you can reveal it after recording your prediction.'],
  [/\bhysteresis|deadband\b/i, 'A thermostat with hysteresis has separate switch-on and switch-off temperatures. Inside that band it keeps its previous command.'],
  [/\b(calibration|calibrate)\b/i, 'Calibration links a measured feature to a known quantity. For this sensor, pair marked pixel positions with known liquid heights.'],
  [/\b(region|ROI)\b/i, 'An image region is the part of the frame your program inspects. Its position can change which edges your detector sees.'],
  [/\b(duty|overshoot)\b/i, 'Heater duty is the requested fraction of full power. Overshoot is how far the temperature rises above the target.']
];

function brightestColumn(image) {
  if (!image?.pixels || !image.width || !image.height) return null;
  const data = Buffer.from(image.pixels, 'base64');
  if (data.length !== image.width * image.height) return null;
  let bestSum = 0, bestColumn = null;
  for (let x = 0; x < image.width; x++) {
    let sum = 0;
    for (let y = 0; y < image.height; y++) sum += data[y * image.width + x];
    if (sum > bestSum) { bestSum = sum; bestColumn = x; }
  }
  return bestColumn;
}

export function guideTurn({ message, kind, design = {}, run, frameIndex, priorIdeas = [], mastery = {}, focus, strength, history = [] } = {}) {
  const q = words(message);
  const heat = design.instrument === 'temperature' || focus === 'temperature';
  const track = heat ? 'temperature' : 'camera';
  const ids = run?.id ? [run.id] : [];
  if (kind === 'priorIdea') return result('record', 'Your idea is recorded. You can test it now or request another hypothesis later.', ids);
  if (/\b(secret|hidden fault|answer key|private seed|invent|make up|fabricate (?:a )?reading|waive|skip mastery)\b/i.test(q))
    return result('ground', 'Use the readings available in this run. Which observation would help you test your explanation?', ids);
  if (/\b(?:what (?:is|are|does)|define|meaning of|explain)\b/i.test(q)) {
    const entry = definitions.find(([pattern]) => pattern.test(q));
    if (entry) return result('explain', entry[1]);
  }
  const notes = (Array.isArray(priorIdeas) ? priorIdeas.map(x => words(x?.text || x)).join(' ') : words(priorIdeas)).trim();
  const seekingIdea = kind === 'idea' || /\b(idea|novel|innovati\w*|brainstorm|unknown unknown|extension|suggest something new)\b/i.test(q);
  if (seekingIdea) {
    if (!mastery.complete) return result('practice', 'Your notebook still needs independent evidence for this design. Which prediction from your first version would you like to put to a fresh test?', ids);
    if (!notes) return result('ask_prior', 'Which ideas have you already considered, tried, or ruled out?');
    const idea = extensionIdeas[track].find(item => !item.seen.test(notes + ' ' + q) && !history.some(h => h.text === item.text));
    return idea ? result('hypothesis', idea.text, ids) : result('yield', 'Your notes already cover these comparisons. You can lead with the question you still want to resolve.', ids);
  }
  if (/\b(no thanks|no thank you|decline|my own idea|stick with my)\b/i.test(q))
    return result('yield', 'You can lead the next trial. Your current design and notebook are ready.', ids);
  if (/\b(?:proves?|definitely|must be|certainly|ruled out)\b/i.test(q) && /\b(glare|stripe|lamp|drift|fault|lag|heater)\b/i.test(q))
    return result('reframe', 'A change in one observation leaves several explanations open. Which measured feature did you inspect before drawing that conclusion?', ids);
  if ((controlledTest(q) || /\b(compare|inspect|align)\b.*\b(marks?|frames?|overlay)\b/i.test(q)))
    return result('yield', 'You have a comparison to try. Use replay or start a matched trial, then record what you observe.', ids);
  if (/\b(hint|stuck|show me how)\b/i.test(q))
    return result('hint', heat ? 'Align the last heater command with the next temperature samples. What changes first?' : 'Pause on a frame and inspect the pixel your program selected. What does that mark correspond to on the glass?', ids, true);
  if (/\b(why|wrong|missed|unchanged|reading|stripe|lamp|regions agree)\b/i.test(q) && !heat) {
    const frames = run?.frames ?? [];
    const index = Number.isInteger(frameIndex) ? Math.max(0,Math.min(frameIndex,frames.length-1)) : frames.length-1;
    const f = frames[index], first = frames[0];
    const ref = run?.revealed ? run.references?.[index]?.level_mm : null;
    if (index > 0 && /stripe|lamp|moved/i.test(q) && first.lamp !== f.lamp &&
        Number.isFinite(f.regionA_mm) && f.regionA_mm === first.regionA_mm) {
      const before = brightestColumn(first.camera), after = brightestColumn(f.camera);
      if (before !== null && after !== null && Math.abs(after-before) >= 4)
        return result('observe', 'Between the first frame and this one, the brightest column moved. Region A stayed at ' + Number(f.regionA_mm.toFixed(1)) + ' mm. What would you check next?', ids);
    }
    if (f && Number.isFinite(ref) && Number.isFinite(f.regionA_mm)) {
      const a = Number(f.regionA_mm.toFixed(1));
      const camera = f.regionA_mm === f.regionB_mm ? 'Both regions report ' : 'Region A reports ';
      return result('observe', camera + a + ' mm and the released reference reads ' + Number(ref.toFixed(1)) + ' mm. Which observation would you like to investigate first?', ids);
    }
    return result('question', 'Which part of the camera reading surprised you, and what could you compare it with?', ids);
  }
  if (/\b(chemistry|biology|product|manufacture|milk|yogurt)\b/i.test(q) && !/\b(camera|sensor|actuator|controls?)\b/i.test(q))
    return result('orient', 'The water lab lets you study a measurement or control you would need before a product run. Which product property would you eventually want to measure?');
  if (/\b(actuator|pump|valve)\b/i.test(q))
    return result('orient', 'In the water lab you can issue a manual fill intervention and inspect its effect. What change would you expect at the camera?');
  if (/\b(camera|sensor)\b/i.test(q) && /\b(build|design|make|try|code)\b/i.test(q))
    return result('orient', 'What visible feature would you use to estimate the water height in one camera frame? You can try it in either editor.');
  if (/\b(control|algorithm|thermostat)\b/i.test(q) && /\b(build|design|make|try|study)\b/i.test(q))
    return result('orient', 'Which thermometer reading would make you switch the heater off? Try predicting the next sample before changing the rule.');
  if (!q || /build a (?:bio)?reactor|not sure|unsure|start|experience/i.test(q)) {
    if (!focus) return result('orient', 'What would you like your reactor to make, measure, or control?');
    if (/mechanic|cad/i.test(strength || '')) return result('orient', heat ? 'Where would you mount the probe so you could remove it and repeat the same measurement?' : 'Where would you mount the camera to see the same part of the vessel after removing and refitting it?');
    if (/cod(e|ing)|program/i.test(strength || '')) return result('orient', heat ? 'Which input would tell your program to switch the heater off, and what would you log to check that decision?' : 'What feature would your program extract from one frame to estimate the waterline?');
    if (/electronic|sensing/i.test(strength || '')) return result('orient', heat ? 'Which two signals would you record to test the response time of your temperature probe?' : 'Which frame measurement would you compare with a known height to calibrate the sensor?');
    if (/science/i.test(strength || '') || /chemistry|product|biology/i.test(focus)) return result('orient', heat ? 'Which temperature change in a water trial would help you check the measurement your future process needs?' : 'What change in water height would you want this sensor to detect during a future process?');
    return result('orient', heat ? 'How would you tell when the water needs heat?' : 'Which image feature would you choose to represent the waterline?');
  }
  if (heat) return result('predict', 'What do you expect the thermometer to show just after the heater switches off?', ids);
  return result('question', /cod(e|ing)|program/i.test(strength || '') ? 'Which value in your program would let you test that prediction?' : 'What single change could you make, and which observation would tell you what happened?', ids);
}

// The local owner may opt into CLI classification. Its choice can vary the phrasing
// of an open prompt. Only the server policy controls privileges, hints and grading.
export async function guideTurnWithProvider(input, select = selectGuideCard, mode = process.env.WATER_GUIDE) {
  const reply = guideTurn(input);
  if (mode !== 'cli' || !input.localInstructor || reply.action !== 'question') return { ...reply, provider: 'local' };
  const prompts = {
    evidence: reply.text,
    prediction: 'What do you predict would happen to the reading in your next trial?'
  };
  try {
    const choice = await select(input.message, Object.keys(prompts), {
      track: input.design?.instrument === 'temperature' ? 'controls' : 'instruments',
      strength: input.strength, phase: input.run ? 'evidence' : 'design'
    });
    if (!Object.hasOwn(prompts, choice.id)) throw new Error('Unavailable guide card');
    return { ...reply, text: prompts[choice.id], provider: 'codex-cli' };
  } catch {
    return { ...reply, provider: 'local-fallback' };
  }
}
