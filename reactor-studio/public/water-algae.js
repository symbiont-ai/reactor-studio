import { openLessonNotebook } from './water-lesson-notebook.js';
import { createAlgaeScene } from './water-algae-scene.js';
import { measure, simulateLighting, HOURS, BUDGET } from './water-algae-model.js';

const $ = id => document.getElementById(id);
const show = (id, visible) => { $(id).hidden = !visible; };
const text = (id, value) => { $(id).textContent = value; };
const trials = {
  base: { name: 'Baseline', led: 100, biomass: 0.4, description: 'Sample A at full light. Measure the light leaving the panel, then check a dry-mass sample.' },
  dim: { name: 'Dimmer LED', led: 60, biomass: 0.4, description: 'Keep sample A in place. Turn the LED down from 100% to 60%.' },
  dense: { name: 'Denser sample', led: 100, biomass: 0.8, description: 'Return the LED to 100%. Replace sample A with a denser sample B.' }
};
const trialIds = Object.keys(trials);
const directions = { higher: 'more', same: 'the same', lower: 'less' };
let state, sheet, run, timer;
setupWalkthrough();
const notebook = await openLessonNotebook('algae', { restoreRun: true });
const key = 'panel-v1';
const scene = createAlgaeScene($('panel'));
let hintIndex = 0;

function load() {
  stopReplay();
  state = notebook.read(key) ?? { depth: 40, position: 'middle', editor: 'blocks', sheets: {} };
  openSheet();
  if (!sheet.verified) state.control = false;
  run = sheet.runs.at(-1);
  show('loading', false);
  show('workbench', true);
  render();
}
function openSheet() {
  // Evidence and controls belong to one optical path. Returning to an old
  // setup restores its full investigation instead of mixing calibrations.
  const name = state.depth + '-' + state.position;
  sheet = state.sheets[name] ??= {
    single: {}, paired: {}, test: 'base', dual: false, verified: false,
    rule: { low: 35, threshold: 0.55, high: 60 }, runs: [], question: ''
  };
}
function save() {
  notebook.write(key, state);
}
function design() {
  return { depth: state.depth, position: state.position, dual: sheet.dual };
}
function samples() {
  return sheet.dual ? sheet.paired : sheet.single;
}
function reading(id, dual = sheet.dual) {
  return measure({ ...design(), dual, ...trials[id] });
}
function direction(id) {
  const delta = reading(id).estimate - reading('base').estimate;
  if (Math.abs(delta) < 0.005) return 'same';
  return delta > 0 ? 'higher' : 'lower';
}
function verifiedCount() {
  return trialIds.filter(id => samples()[id]?.revealed).length;
}
function showValue(id, label, unit) {
  const value = document.createElement('small');
  value.textContent = unit;
  $(id).replaceChildren(label + ' ', value);
}
function presentPanel(settings, data, checked) {
  scene.update({ ...design(), ...settings });
  text('lamp-label', 'LED ' + settings.led + '%');
  $('lamp-label').parentElement.classList.toggle('unlit', settings.led === 0);
  text('light-label', sheet.dual ? 'Light in / out' : 'Light out');
  const light = data ? (sheet.dual ? data.incident.toFixed(0) + ' / ' : '') + data.transmitted.toFixed(1) : '—';
  showValue('light', light, data ? 'rel.' : '');
  showValue('estimate', data?.estimate == null ? '—' : data.estimate.toFixed(2), data?.estimate == null ? '' : 'g/L');
  text('check-label', state.control ? 'Panel biomass' : 'Dry-mass sample');
  if (state.control) showValue('reference', data ? data.biomass.toFixed(3) : '—', data ? 'g/L' : '');
  else if (checked) showValue('reference', data.reference.toFixed(2), 'g/L');
  else text('reference', data ? 'Sealed' : '—');
}

function codeForSetup() {
  if (state.control) {
    const { threshold, low, high } = sheet.rule;
    return 'led = switch_at(' + threshold + ', ' + low + ', ' + high + ')';
  }
  return 'panel(' + state.depth + ')\nlight = transmitted(' + state.position + ')\n' +
    'biomass = density(light' + (sheet.dual ? ', incident()' : '') + ')';
}
function programError(message = '') {
  text('program-error', message);
  show('program-error', !!message);
}
function showEditor() {
  const blocks = state.editor === 'blocks';
  $('blocks').setAttribute('aria-pressed', String(blocks));
  $('code').setAttribute('aria-pressed', String(!blocks));
  show('sensor-blocks', blocks && !state.control);
  show('led-blocks', blocks && state.control);
  show('code-editor', !blocks);
  $('source').value = codeForSetup();
  $('depth').value = state.depth;
  text('depth-value', state.depth + ' mm');
  $('position').value = state.position;
  for (const name of ['threshold', 'low', 'high']) $(name).value = sheet.rule[name];
  text('program-heading', state.control ? 'LED controller' : 'Sensor design');
  text('signal', sheet.dual ? 'Light out ÷ light in → biomass estimate' : 'Light out → biomass estimate');
  text('syntax', state.control
    ? 'switch_at(threshold in g/L, low %, high %). Use 0.20–1.20 in steps of 0.05 and 10–100% in steps of 5.'
    : 'Set panel depth to 20–60 mm in steps of 5. Place the detector at upper, middle or lower.');
  text('program-note', state.control
    ? 'Your paired sensor drives the LEDs. Start low. Each hour, use the previous estimate to select the next setting.'
    : (sheet.dual ? 'Both detectors sit at the same height. Retest the pair with the original three conditions.'
      : 'The detector assumes full light at its height. Each depth and height keeps its own test results.'));
  programError();
}
function setGeometry(depth, position) {
  if (depth === state.depth && position === state.position) return;
  state.depth = depth;
  state.position = position;
  openSheet();
  run = sheet.runs.at(-1);
  save();
  render();
}
function setRule(rule) {
  // Use the engine's validation for the two equivalent editors.
  simulateLighting(design(), rule);
  sheet.rule = rule;
  programError();
  save();
}
function applyProgram() {
  try {
    if (state.control) {
      const match = /^led\s*=\s*switch_at\(\s*(\d*\.?\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec($('source').value.trim());
      if (!match) throw Error('Use led = switch_at(threshold, low, high).');
      setRule({ threshold: Number(match[1]), low: Number(match[2]), high: Number(match[3]) });
    } else {
      const lines = $('source').value.trim().split(/\n/).map(line => line.replace(/\s/g, ''));
      const path = /^panel\((\d+)\)$/.exec(lines[0]);
      const detector = /^light=transmitted\((upper|middle|lower)\)$/.exec(lines[1]);
      const density = sheet.dual ? 'biomass=density(light,incident())' : 'biomass=density(light)';
      if (!path || !detector || lines.length !== 3 || lines[2] !== density) {
        throw Error('Use the three lines shown in this sensor program. Edit the depth and detector height.');
      }
      const depth = Number(path[1]);
      if (depth < 20 || depth > 60 || depth % 5) throw Error('Choose 20–60 mm in steps of 5.');
      setGeometry(depth, detector[1]);
    }
    showEditor();
    return true;
  } catch (error) {
    programError(error.message);
    return false;
  }
}
function ready() {
  if (state.editor === 'code' && $('source').value !== codeForSetup()) {
    programError('Apply your code before taking a reading or running a trial.');
    return false;
  }
  if (state.control && state.editor === 'blocks') {
    try {
      setRule({ low: $('low').valueAsNumber, high: $('high').valueAsNumber, threshold: $('threshold').valueAsNumber });
    } catch (error) {
      programError(error.message);
      return false;
    }
  }
  return true;
}

function showTests() {
  const id = sheet.test;
  const trial = trials[id];
  const entry = samples()[id];
  const data = entry && reading(id);
  for (const button of $('cases').children) {
    const name = button.dataset.test;
    button.disabled = name !== 'base' && !samples().base?.revealed;
    button.setAttribute('aria-pressed', String(name === id));
    button.textContent = (samples()[name]?.revealed ? '✓ ' : '') + trials[name].name;
  }
  text('count', verifiedCount() + ' of 3 checked');
  text('condition', trial.description);
  show('prediction-field', id !== 'base' && !entry);
  $('prediction').value = '';
  show('measure', !entry?.revealed);
  text('measure', entry ? 'Reveal dry-mass sample' : id === 'base' ? 'Measure baseline' : 'Measure light');
  let message = '';
  if (entry) {
    message = id === 'base' ? 'Baseline estimate ' + data.estimate.toFixed(2) + ' g/L.'
      : 'You predicted ' + directions[entry.prediction] + ' biomass. The sensor estimated ' + directions[direction(id)] +
        ' (' + data.estimate.toFixed(2) + ' g/L).';
    if (entry.revealed) {
      message += ' The sample measured ' + data.reference.toFixed(2) + ' g/L.';
      if (verifiedCount() < 3) message += ' Choose another test above.';
    }
  }
  text('test-result', message);
  presentPanel(trial, data, entry?.revealed);
}
function measureTrial() {
  if (!ready()) return;
  const id = sheet.test;
  if (!samples()[id]) {
    const prediction = $('prediction').value;
    if (id !== 'base' && !prediction) {
      text('test-result', 'Choose your prediction first. You can learn from either outcome.');
      $('prediction').focus();
      return;
    }
    samples()[id] = { prediction, revealed: false };
  } else {
    samples()[id].revealed = true;
  }
  save();
  showTests();
  showHistory();
  assessment();
  guide();
}

function guide() {
  hintIndex = 0;
  text('hint', 'Give me a hint');
  let prompt;
  if (state.control) {
    if (sheet.completed) prompt = 'You have a tested controller. What new energy budget or panel depth would challenge your explanation?';
    else if (!run) prompt = 'When will the sensor first cross your threshold? Predict how that switch will affect the energy left at hour 12.';
    else if (!comparison().some(switched)) prompt = 'Did the lamp ever change brightness before it ran out of power? Compare your threshold with the sensor readings in the replay.';
    else if (sheet.runs.length >= 2) prompt = 'Compare the hours lit and the final biomass for both rules. Which outcome supports your prediction?';
    else prompt = 'You used ' + run.energy.toFixed(1) + ' Wh. Which one setting would you change for your second run, and why?';
  } else if (sheet.verified) {
    prompt = 'Your sensor passed both tests. How could you use its estimate to decide when to adjust the LEDs?';
  } else if (sheet.understood && !sheet.dual) {
    prompt = 'What if you also measured light entering the panel? Try using the fraction that gets through. What would you expect when the lamp dims?';
  } else if (verifiedCount() === 3) {
    prompt = sheet.dual ? 'Compare each estimate with its own sample. What changed after you paired the detectors?'
      : 'Which change fooled your detector? Look for a mismatch between the estimate and the dry-mass result.';
  } else if (!samples().base) {
    prompt = sheet.dual ? 'Make a fresh baseline with both detectors. Keep the original panel and sample so you can compare the designs.'
      : 'Biomass is the dry mass of algae in a liter. Choose a panel depth and detector height, then take your first reading.';
  } else if (samples()[sheet.test] && !samples()[sheet.test].revealed) {
    prompt = 'You have an optical estimate. What independent measurement could you use to check it?';
  } else if (sheet.test === 'base' || samples()[sheet.test]) {
    prompt = 'Which test will you try next? Keep one thing fixed so you can explain what changed the reading.';
  } else {
    prompt = 'Before you measure, predict what the instrument will report. How could you tell whether the algae actually changed?';
  }
  text('guidance', prompt);
}
function hint() {
  const hints = state.control ? [
    'Compare the previous hour’s estimate with your switch threshold. Scrub ahead one hour. Which LED setting did the rule choose?',
    'The lamp uses 10 W at 100%. At half power, one simulated hour uses 5 Wh. Check the energy bar before the switch and after it.'
  ] : sheet.dual ? [
    'Compare the dim test with baseline. What happened to the light on each side of the panel?',
    'Divide light out by light in for each row. Does the fraction change when only lamp power changes?'
  ] : [
    'Compare each test to the baseline. Which one changes only the light source?',
    'Separate what your detector saw from what the independent sample showed. Did they always move together?'
  ];
  text('guidance', hints[hintIndex]);
  hintIndex++;
  if (hintIndex === hints.length) {
    text('hint', 'Let me try');
  } else {
    text('hint', 'Another hint');
  }
}

function question(id, prompt, options) {
  const label = document.createElement('label');
  label.textContent = prompt;
  const select = document.createElement('select');
  select.id = id;
  select.required = true;
  select.add(new Option('Choose an answer', ''));
  for (const [value, title] of options) select.add(new Option(title, value));
  label.append(select);
  $('questions').append(label);
}
function comparison() {
  return sheet.runs.slice(-2);
}
function switched(item) {
  return item.frames.some(frame => frame.led > item.rule.low);
}
function assessment() {
  const runs = comparison();
  const canCompare = runs.length === 2 && runs.some(switched) && runs.some(r => r.cutoffHour === null);
  const complete = state.control ? sheet.completed : sheet.dual ? sheet.verified : sheet.understood;
  const available = state.control ? canCompare : verifiedCount() === 3;
  show('assessment', available);
  if (!available) return;
  $('questions').replaceChildren();
  text('feedback', '');
  show('reasoning', !complete || state.control);
  show('check-answer', !complete);
  show('next', complete && !state.control);
  if (state.control) {
    text('reflection', complete ? 'Lighting challenge complete' : 'Compare your last two runs');
    if (complete) {
      text('feedback', sheet.completed);
      return;
    }
    question('answer-a', 'Which run would you choose? Require 12 hours of light, then favor higher final biomass.',
      runs.map(r => [String(r.id), 'Run ' + r.id]));
    question('answer-b', 'Did that run support your prediction about the energy budget?',
      [['yes', 'Yes'], ['no', 'No']]);
  } else if (sheet.dual) {
    text('reflection', complete ? 'Sensor verified against both samples' : 'Check your new sensor');
    text('next', 'Control the lighting →');
    if (complete) return;
    const choices = [['lower', 'Lower'], ['same', 'The same'], ['higher', 'Higher']];
    question('answer-a', 'With dimmer LEDs, how did the paired estimate compare to baseline?', choices);
    question('answer-b', 'How did the independent sample for the denser test compare to baseline?', choices);
  } else {
    text('reflection', complete ? 'Try measuring the incoming light, too' : 'Explain the evidence');
    text('next', 'Add an incoming-light detector');
    if (complete) return;
    question('answer-a', 'Which test changed the estimate while the dry mass stayed the same?',
      [['dense', 'Denser sample'], ['dim', 'Dimmer LED'], ['neither', 'Neither test']]);
    question('answer-b', 'What could cause a drop in outgoing light alone?',
      [['algae', 'Only a denser sample'], ['lamp', 'Only a dimmer lamp'], ['ambiguous', 'Either change could cause it']]);
  }
}
function checkAnswer(event) {
  event.preventDefault();
  const a = $('answer-a').value;
  const b = $('answer-b').value;
  let error = '';
  if (state.control) {
    const runs = comparison();
    const choice = runs.find(r => String(r.id) === a);
    const fullRuns = runs.filter(r => r.cutoffHour === null);
    const best = Math.max(...fullRuns.map(r => Number(r.finalBiomass.toFixed(3))));
    if (choice.cutoffHour !== null) error = 'Check the hours lit. Which rule kept the lamp powered through hour 12?';
    else if (Number(choice.finalBiomass.toFixed(3)) < best) error = 'Both rules stayed within budget. Compare their final biomass readings.';
    else if ((choice.forecast === 'full') !== (b === 'yes')) error = 'Read your original prediction for that run. Did you expect the lamp to stay on?';
    else sheet.completed = 'Run ' + a + ' finished at ' + choice.finalBiomass.toFixed(3) + ' g/L using ' +
      choice.energy.toFixed(1) + ' Wh. The full 12 hours of light ' + (b === 'yes' ? 'supported' : 'overturned') + ' your prediction.';
  } else if (sheet.dual) {
    if (a !== direction('dim')) error = 'Compare the paired estimates in g/L for baseline and dimmer light.';
    else if (b !== 'higher') error = 'Compare the dry-mass column for sample A and sample B.';
    else sheet.verified = true;
  } else {
    if (a !== 'dim') error = 'Look for two matching dry-mass readings with different sensor estimates.';
    else if (b !== 'ambiguous') error = 'Compare the outgoing light in each test with baseline. How many tests reduced it?';
    else sheet.understood = true;
  }
  if (error) {
    text('feedback', error);
    text('guidance', error);
    return;
  }
  save();
  assessment();
  navigation();
  guide();
  if (!state.control) $('next').focus({ preventScroll: true });
}
function stopReplay() {
  clearInterval(timer);
  timer = null;
  text('play', 'Replay');
}
function selectHour(hour) {
  const frame = run.frames[hour];
  $('hour').value = hour;
  text('time', hour + ' / ' + HOURS + ' h');
  $('budget').value = frame.energy;
  text('consumption', frame.energy.toFixed(1) + ' / ' + BUDGET + ' Wh');
  presentPanel(frame, frame, false);
  const prefix = 'Run ' + run.id + ' · ';
  let decision;
  if (hour === 0) decision = 'The lamp starts at ' + run.rule.low + '%. The first estimate will set the next hour’s light.';
  else if (!frame.led) decision = 'The energy budget ran out at ' + run.cutoffHour.toFixed(2) + ' h. The sensor needs light to take a reading.';
  else if (hour === HOURS) decision = 'Final sample. The lamp stayed on for 12 hours. Replay to inspect the controller’s decisions.';
  else {
    const previous = run.frames[hour - 1].estimate;
    const comparison = previous >= run.rule.threshold ? ' ≥ ' : ' < ';
    decision = 'Previous estimate ' + previous.toFixed(3) + comparison + run.rule.threshold.toFixed(2) +
      ' g/L. The controller selected ' + frame.led + '% light.';
  }
  text('decision', prefix + decision);
  drawPlot();
}
function replay() {
  if (timer) {
    stopReplay();
    return;
  }
  $('algae-video').pause();
  let hour = Number($('hour').value);
  if (hour === HOURS) hour = 0;
  selectHour(hour);
  text('play', 'Pause');
  timer = setInterval(() => {
    selectHour(++hour);
    if (hour === HOURS) stopReplay();
  }, 650);
}
function runLighting() {
  if (!ready()) return;
  const forecast = $('forecast').value;
  if (!forecast) {
    text('run-result', 'Predict whether the lamp will stay on for all 12 hours.');
    $('forecast').focus();
    return;
  }
  const previous = sheet.runs.at(-1);
  if (previous && ['low', 'high', 'threshold'].every(k => sheet.rule[k] === previous.rule[k])) {
    text('run-result', 'That rule is already recorded. Change one setting to compare the results.');
    return;
  }
  run = { id: (previous?.id ?? 0) + 1, rule: { ...sheet.rule }, forecast, ...simulateLighting(design(), sheet.rule) };
  sheet.runs.push(run);
  sheet.completed = '';
  $('forecast').value = '';
  save();
  showLighting();
  assessment();
  guide();
}
function showLighting() {
  stopReplay();
  text('count', sheet.runs.length + (sheet.runs.length === 1 ? ' run' : ' runs'));
  show('timeline', !!run);
  text('run-result', '');
  showHistory();
  if (!run) {
    presentPanel({ led: sheet.rule.low, biomass: 0.4 }, null, false);
    return;
  }
  selectHour(HOURS);
  const lit = run.cutoffHour === null ? 'lit for all 12 hours' : 'power ran out at ' + run.cutoffHour.toFixed(2) + ' h';
  let message = 'Run ' + run.id + ' · ' + lit + '. Final biomass ' + run.finalBiomass.toFixed(3) + ' g/L.';
  if (sheet.runs.length === 1) message += ' Change a setting and run again.';
  else if (!comparison().some(r => r.cutoffHour === null)) message += ' Try a rule that lasts all 12 hours.';
  else if (!comparison().some(switched)) message += ' Neither rule switched brightness. Try a threshold the sensor can cross with two different LED settings.';
  text('run-result', message);
}
function drawPlot() {
  const canvas = $('plot');
  if (!canvas || !run || !canvas.clientWidth) return;
  const scale = window.devicePixelRatio || 1;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.font = '12px "Segoe UI", sans-serif';
  const x = h => 33 + h / HOURS * (width - 79);
  const y = n => height - 23 - n * (height - 50);
  const max = Math.ceil(Math.max(1, run.finalBiomass) * 10) / 10;
  const amber = '#965a0f', green = '#16604c';
  ctx.fillStyle = green;
  ctx.fillText('Biomass (g/L)', 0, 12);
  ctx.fillStyle = amber;
  ctx.textAlign = 'right';
  ctx.fillText('LED output', width, 12);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#53675e';
  for (const hour of [0, 3, 6, 9, 12]) ctx.fillText(hour + ' h', x(hour), height - 4);
  for (const level of [0, .5, 1]) {
    ctx.fillStyle = '#d8e1d6';
    ctx.fillRect(x(0), y(level), x(HOURS) - x(0), 1);
    ctx.fillStyle = green;
    ctx.fillText((level * max).toFixed(2), 13, y(level) + 4);
    ctx.fillStyle = amber;
    ctx.fillText(level * 100 + '%', width - 21, y(level) + 4);
  }
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.strokeStyle = amber;
  for (const f of run.frames.slice(0, -1)) {
    const end = Math.min(f.hour + 1, run.cutoffHour ?? HOURS);
    if (end <= f.hour) break;
    ctx.lineTo(x(f.hour), y(f.led / 100));
    ctx.lineTo(x(end), y(f.led / 100));
  }
  if (run.cutoffHour !== null) {
    ctx.lineTo(x(run.cutoffHour), y(0));
    ctx.lineTo(x(HOURS), y(0));
  }
  ctx.stroke();
  ctx.strokeStyle = green;
  ctx.beginPath();
  for (const f of run.frames) ctx.lineTo(x(f.hour), y(f.biomass / max));
  ctx.stroke();
  const frame = run.frames[Number($('hour').value)];
  ctx.fillStyle = '#27473780';
  ctx.fillRect(x(frame.hour) - .5, y(1), 1, y(0) - y(1));
  ctx.beginPath();
  ctx.arc(x(frame.hour), y(frame.biomass / max), 4, 0, Math.PI * 2);
  ctx.fillStyle = green;
  ctx.fill();
}

function table(columns) {
  const result = document.createElement('table');
  const row = result.createTHead().insertRow();
  for (const title of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = title;
    row.append(th);
  }
  $('history').append(result);
  return result.createTBody();
}
function addRow(body, name, values, selected, action) {
  const row = body.insertRow();
  row.classList.toggle('selected', selected);
  const header = document.createElement('th');
  header.scope = 'row';
  const button = document.createElement('button');
  button.textContent = name;
  button.addEventListener('click', action);
  header.append(button);
  row.append(header);
  for (const value of values) row.insertCell().textContent = value;
}
function showHistory() {
  $('history').replaceChildren();
  text('setup', state.depth + ' mm · ' + state.position + ' · ' + (sheet.dual ? 'Paired detectors' : 'Single detector'));
  $('question').value = sheet.question;
  if (state.control) {
    if (!run) {
      text('history', 'Your LED settings, predicted duration and measured results will appear here.');
      return;
    }
    const plot = document.createElement('canvas');
    plot.id = 'plot';
    plot.setAttribute('role', 'img');
    plot.setAttribute('aria-label', 'Run ' + run.id + ' biomass and LED output over time. Use the hour slider to inspect the results.');
    $('history').append(plot);
    const body = table(['Run', 'LED %', 'Switch g/L', 'Prediction', 'Lit (h)', 'Wh', 'End g/L']);
    for (const item of sheet.runs) {
      addRow(body, '#' + item.id, [
        item.rule.low + ' / ' + item.rule.high, item.rule.threshold.toFixed(2),
        item.forecast === 'full' ? 'Full' : 'Early', (item.cutoffHour ?? HOURS).toFixed(2),
        item.energy.toFixed(1), item.finalBiomass.toFixed(3)
      ], run === item, () => { run = item; showLighting(); });
    }
    return;
  }
  const ids = trialIds.filter(id => samples()[id]);
  if (!ids.length) {
    text('history', sheet.dual ? 'Repeat the baseline and both tests. Each new reading will appear beside the original estimate.'
      : 'Take a baseline reading to start your comparison.');
    return;
  }
  const columns = sheet.dual ? ['Test', 'In / out', 'First g/L', 'Paired g/L', 'Sample g/L']
    : ['Test', 'LED', 'Light out', 'Estimate g/L', 'Sample g/L'];
  const body = table(columns);
  for (const id of ids) {
    const data = reading(id);
    const values = sheet.dual ? [data.incident.toFixed(0) + ' / ' + data.transmitted.toFixed(1), reading(id, false).estimate.toFixed(2)]
      : [trials[id].led + '%', data.transmitted.toFixed(1)];
    values.push(data.estimate.toFixed(2), samples()[id].revealed ? data.reference.toFixed(2) : 'Sealed');
    addRow(body, trials[id].name, values, sheet.test === id, () => chooseTest(id));
  }
}

function navigation() {
  for (const id of ['sensor-step', 'control-step']) $(id).removeAttribute('aria-current');
  $(state.control ? 'control-step' : 'sensor-step').setAttribute('aria-current', 'step');
  $('control-step').disabled = !sheet.verified;
  $('control-step').title = sheet.verified ? 'Use this sensor to control lighting' : 'Verify your sensor to unlock lighting control';
  text('objective', state.control ? 'Use your verified sensor to control 12 hours of light with 60 Wh.'
    : 'Can your sensor tell a dimmer lamp from a denser algae sample?');
}
function render() {
  stopReplay();
  navigation();
  showEditor();
  show('sensor-trials', !state.control);
  show('control-trials', state.control);
  show('timeline', false);
  text('experiment-heading', state.control ? 'Energy challenge' : sheet.dual ? 'Retest the pair' : 'Test the sensor');
  if (state.control) showLighting();
  else {
    showTests();
    showHistory();
  }
  assessment();
  guide();
}
function changeStage(control) {
  if (control && !sheet.verified) return;
  state.control = control;
  $('forecast').value = '';
  save();
  render();
  $(control ? 'control-step' : 'sensor-step').focus();
}
function chooseTest(id) {
  if (!ready()) return;
  sheet.test = id;
  save();
  showTests();
  showHistory();
  guide();
}

function setupWalkthrough() {
  const panel = $('walkthrough');
  const video = $('algae-video');
  const list = $('algae-chapters').querySelector('ol');
  const chapters = [
    [0, 'Design a sensor for an algae photobioreactor'],
    [6.2, 'Choose the light path'],
    [15.52, 'Check the first reading'],
    [25.36, 'Dim the lamp with the same sample'],
    [36.52, 'Change only the sample'],
    [46.68, 'Explain the mismatch'],
    [55, 'Add a second detector'],
    [64.76, 'Test the new design'],
    [77.68, 'Connect the verified sensor to the LEDs'],
    [85.84, 'Program a lighting rule'],
    [97.84, 'See what triggered the switch'],
    [109.88, 'Change one setting and compare'],
    [119.88, 'Choose a rule using both runs']
  ];
  const buttons = chapters.map(([start, title]) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const time = document.createElement('time');
    time.dateTime = 'PT' + start + 'S';
    time.textContent = Math.floor(start / 60) + ':' + String(Math.floor(start % 60)).padStart(2, '0');
    button.type = 'button';
    button.append(time, title);
    button.onclick = () => {
      video.currentTime = start;
      video.play().catch(error => {
        if (error.name !== 'AbortError') show('video-status', true);
      });
      video.scrollIntoView({ block: 'nearest' });
    };
    item.append(button);
    list.append(item);
    return button;
  });
  let current;
  video.addEventListener('timeupdate', () => {
    const index = chapters.findLastIndex(([start]) => start <= video.currentTime);
    if (current === buttons[index]) return;
    current?.removeAttribute('aria-current');
    current = buttons[index];
    current?.setAttribute('aria-current', 'true');
  });
  video.addEventListener('play', stopReplay);
  video.addEventListener('playing', () => show('video-status', false));
  video.addEventListener('error', () => show('video-status', true));
  $('close-walkthrough').onclick = () => {
    panel.open = false;
    panel.querySelector('summary').focus({ preventScroll: true });
    $('main').scrollIntoView();
  };
  panel.addEventListener('toggle', () => {
    if (panel.open) return;
    video.pause();
    if (location.hash === '#walkthrough') history.replaceState(history.state, '', location.pathname + location.search);
  });
  function openLinkedFilm() {
    if (location.hash !== '#walkthrough') return;
    panel.open = true;
    panel.scrollIntoView();
  }
  window.addEventListener('hashchange', openLinkedFilm);
  window.addEventListener('pagehide', () => video.pause());
  openLinkedFilm();
}

for (const id of trialIds) {
  const button = document.createElement('button');
  button.dataset.test = id;
  button.addEventListener('click', () => chooseTest(id));
  $('cases').append(button);
}
$('sensor-step').onclick = () => changeStage(false);
$('control-step').onclick = () => changeStage(true);
$('reset-view').onclick = scene.reset;
$('hint').onclick = () => hintIndex === 2 ? guide() : hint();
$('depth').oninput = () => {
  const depth = Number($('depth').value);
  text('depth-value', depth + ' mm');
  scene.update({ ...design(), depth, ...trials[sheet.test] });
};
$('depth').onchange = () => setGeometry(Number($('depth').value), state.position);
$('position').onchange = () => setGeometry(state.depth, $('position').value);
$('apply').onclick = applyProgram;
for (const editor of ['blocks', 'code']) {
  $(editor).onclick = () => {
    if (editor === state.editor) return;
    if (state.editor === 'blocks' && !ready()) return;
    state.editor = editor;
    showEditor();
    save();
  };
}
$('measure').onclick = measureTrial;
$('reasoning').onsubmit = checkAnswer;
$('next').onclick = () => {
  if (sheet.verified) changeStage(true);
  else if (sheet.understood) {
    sheet.dual = true;
    sheet.test = 'base';
    save();
    render();
    $('measure').focus();
  }
};
for (const id of ['threshold', 'low', 'high']) {
  $(id).onchange = () => {
    if (ready() && !run) presentPanel({ led: sheet.rule.low, biomass: 0.4 }, null, false);
  };
}
$('run').onclick = runLighting;
$('play').onclick = replay;
$('hour').oninput = () => {
  stopReplay();
  selectHour(Number($('hour').value));
};
$('question').oninput = () => {
  sheet.question = $('question').value;
  save();
};
window.addEventListener('resize', drawPlot);
window.addEventListener('pagehide', stopReplay);
notebook.onExternalChange(key, load);
load();
