// The renderer consumes the recorded public frame. Measurement and reference
// series can be inspected independently, including when an instrument drops out.
const el = id => document.getElementById(id);
const set = (id, value) => { el(id).textContent = value; };
const reading = (value, unit, places = 1) => Number.isFinite(value)
  ? Number(value.toFixed(places)) + ' ' + unit
  : 'Unavailable';
const grayCanvas = document.createElement('canvas');
const palette = { A: '#74d9c8', B: '#ffc368' };

function drawFrame(camera, overlay) {
  const canvas = el('feed');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!camera) return;
  const raw = atob(camera.pixels);
  grayCanvas.width = camera.width;
  grayCanvas.height = camera.height;
  const off = grayCanvas.getContext('2d');
  const image = off.createImageData(camera.width, camera.height);
  for (let i = 0; i < raw.length; ++i) {
    const v = raw.charCodeAt(i);
    image.data.set([v, v, v, 255], i * 4);
  }
  off.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(grayCanvas, 0, 0, w, h);
  if (!overlay) return;
  for (const name of ['A', 'B']) {
    const bounds = camera.regions[name];
    if (!bounds) continue;
    const x = bounds[0] * w / camera.width;
    const width = (bounds[1] - bounds[0]) * w / camera.width;
    const row = camera.marks[name];
    ctx.strokeStyle = ctx.fillStyle = palette[name];
    ctx.lineWidth = 2;
    if (Number.isFinite(row)) {
      const y = (row + .5) * h / camera.height;
      ctx.strokeRect(x, y - 5, width, 10);
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(name, x + 2, Math.max(14, y - 9));
    } else {
      ctx.setLineDash([3, 4]);
      ctx.strokeRect(x, 1, width, h - 2);
      ctx.setLineDash([]);
    }
  }
}

function drawTrace(run, index, showPower) {
  const canvas = el('trace'), ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!run?.frames?.length) return;
  const frames = run.frames;
  const width = w - 75, top = 15, bottom = h - 27;
  const data = frames.map(f => showPower ? f.appliedPower_W : f.temperature_C);
  const good = data.filter(Number.isFinite);
  const low = showPower ? 0 : Math.floor(Math.min(...good, 25) * 10) / 10;
  const high = showPower ? Math.max(10, ...good) : Math.max(low + .2, Math.ceil(Math.max(...good, 25) * 10) / 10);
  const x = i => 54 + width * i / Math.max(1, frames.length - 1);
  const y = v => bottom - (bottom - top) * (v - low) / (high - low);
  ctx.font = '15px sans-serif'; ctx.fillStyle = '#506456';
  ctx.strokeStyle = '#cbd2c6'; ctx.lineWidth = 1;
  for (const v of [low, high]) {
    ctx.beginPath(); ctx.moveTo(x(0), y(v)); ctx.lineTo(w - 12, y(v)); ctx.stroke();
    ctx.fillText(showPower ? String(v) : v.toFixed(1), 4, y(v) + 4);
  }
  ctx.fillText('0 s', x(0), h - 4);
  ctx.fillText(frames.at(-1).time_s + ' s', w - 43, h - 4);
  ctx.beginPath(); ctx.strokeStyle = showPower ? '#a57128' : '#34796b'; ctx.lineWidth = 3;
  let previous = false;
  data.forEach((v, i) => {
    if (!Number.isFinite(v)) { previous = false; return; }
    if (previous) ctx.lineTo(x(i), y(v)); else ctx.moveTo(x(i), y(v));
    previous = true;
  });
  ctx.stroke(); ctx.strokeStyle = '#233f33'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x(index), top - 3); ctx.lineTo(x(index), bottom + 3); ctx.stroke();
}

function evidenceTable(frame, reference, events) {
  const table = document.createElement('table'); table.className = 'evidence';
  const add = (label, value) => {
    const row = table.insertRow();
    const name = document.createElement('th'); name.scope = 'row'; name.textContent = label;
    row.append(name); row.insertCell().textContent = value;
  };
  add('Detector A · pixel row', frame.camera.marks.A ?? 'Unavailable');
  add('Region A · recorded estimate', reading(frame.regionA_mm,'mm',3));
  if (frame.camera.regions.B) add('Detector B · pixel row', frame.camera.marks.B ?? 'Unavailable');
  if (frame.camera.regions.B) add('Region B · recorded estimate', reading(frame.regionB_mm,'mm',3));
  if (reference) add('Sight glass · recorded reference', reading(reference.level_mm,'mm',3));
  add('Lamp position', frame.lamp);
  add('Water moved this second', reading(frame.pumpDelta_L, 'L', 3));
  if (reference) add('Independent water temperature', reading(reference.temperature_C, '°C', 3));
  for (const e of events) add('Intervention · ' + e.time_s + ' s', e.type + ' · ' + (e.type === 'service' ? '' : e.value + ' · ') + e.status);
  el('evidence-table').replaceChildren(table);
}

export function renderReadouts(run, index, design, options = {}) {
  const f = run?.frames?.[index];
  const ref = run?.revealed ? run.references?.[index] : null;
  const b = f ? !!f.camera.regions.B : design?.regionB != null;
  const description = f ? Object.entries(f.camera.regions).filter(([,bounds]) => bounds).map(([name,bounds]) =>
    name + ' samples columns ' + bounds[0] + ' to ' + (bounds[1]-1) + ', selected row ' + (f.camera.marks[name] ?? 'unavailable')).join('. ') : '';
  el('feed').setAttribute('aria-label',f ? 'Recorded grayscale frame at ' + f.time_s + ' seconds. ' + description + '.' : 'No recorded camera frame.');
  el('trace').setAttribute('aria-label',options.showPower ? 'Applied heater power and current replay time.' : 'Measured temperature and current replay time.');
  el('reading-b-row').hidden = !b;
  el('camera-empty').hidden = !!f;
  set('camera-state', f ? 'Simulated frame' : 'No frame');
  set('frame-clock', f ? f.time_s + ' s' : '—');
  set('reading-a', f ? reading(f.regionA_mm, 'mm') : '—');
  set('reading-b', f ? reading(f.regionB_mm, 'mm') : '—');
  set('reading-ref', ref ? reading(ref.level_mm, 'mm') : 'Sealed');
  const activeComparator = design?.instrument === 'camera' && design.editor === 'code'
    ? /^\s*warn\s*=/m.test(design.code)
    : design?.compareEnabled !== false;
  let warning = f?.warning || '—';
  if (warning === 'quiet' && !b) warning = 'Single region';
  else if (warning === 'quiet' && !activeComparator) warning = 'Comparison off';
  set('reading-warn',warning);
  el('reveal-reference').disabled = !f || !!run.revealed || options.readOnly;
  set('reveal-reference', run?.revealed ? 'Reference revealed' : 'Reveal reference');
  drawFrame(f?.camera, options.overlay !== false);
  if (!f) return;
  el('scrub').max = String(run.frames.length - 1); el('scrub').value = String(index);
  set('clock', f.time_s + ' s');
  set('replay-info', (run.mode === 'blind' ? 'Unfamiliar' : 'Practice') + ' · Revision ' + run.revision);
  set('reading-temp', reading(f.temperature_C, '°C', 3));
  set('reading-duty', reading(100 * f.heaterDuty, '%', 0));
  set('reading-power', reading(f.appliedPower_W, 'W', 1));
  drawTrace(run, index, options.showPower);
  evidenceTable(f, ref, run.events || []);
}
