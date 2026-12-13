import { createWaterScene } from './water-scene.js';
import { renderReadouts } from './water-readouts.js';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const set = (id, value) => { $(id).textContent = value; };
const show = (id, visible) => { $(id).hidden = !visible; };
const names = {distek: 'Distek BIOne · 2 L', cytiva: 'Cytiva XDR-10 · 10 L', blank: 'Original design'};
const origins = {
  distek: 'BIOne 1250 with a 2 L autoclavable glass vessel.',
  cytiva: 'Xcellerex XDR-10 with a Pro 29041068 bag and viewing window.',
  blank: 'Choose a vessel size and assemble the camera, probe, heater and mount.'
};
const modelSource = {
  distek: ['Distek dimensional table','https://www.distekinc.com/media/brochures/distek-bione-autoclavable-bioreactor-for-cell-culture-and-microbial-applications.pdf#page=2'],
  cytiva: ['Historical liner drawing, figure 2.2','https://discovery.ucl.ac.uk/id/eprint/10072508/1/Rutley_10072508_thesis.pdf#page=76']
};
const parts = {vessel: 'Water vessel', mount: 'Mount', camera: 'External camera', probe: 'Temperature probe', heater: 'Heater', connected: 'Instrument connections'};
const criteria = {explain: 'Explain the first design', predict: 'Predict its response', unfamiliar: 'Transfer to unfamiliar trials', discriminate: 'Distinguish competing explanations'};
const componentNames = {opticalPose:'Camera pose and image calibration',fillHeight:'Fill-to-height curve',thermalResponse:'Water and wall response',mountFit:'Mount fit',thermometer:'Thermometer'};
const preview = {origin:'distek', fill_L:1.35, lamp:50, cameraHeight_mm:0, vesselDiameter_mm:130, vesselHeight_mm:250};
const scene = createWaterScene($('scene'));
const s = {
  user:null, project:null, design:null, run:null, replayProject:null, submission:null, frame:0, catalog:false,
  authMode:'enroll', dirty:false, conflict:false, conflictBase:null, saving:null, timer:0, playTimer:0, history:[], mastery:null, opening:''
};
const receipts = new Map();
const clone = data => structuredClone(data);
const elem = (tag, text = '', className = '') => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const notice = (msg = '', level = 'info') => {
  set('notice',msg); $('notice').dataset.level = level; show('notice',!!msg);
};
function report(err) {
  notice(err.message || String(err), 'error');
  if ($('dialog').open) {
    let target = $('dialog-content').querySelector('[data-error]');
    if (!target) { target = elem('p','','form-message'); target.dataset.error = ''; target.setAttribute('role','alert'); $('dialog-content').append(target); }
    target.textContent = err.message;
  }
}
function listen(node, type, fn) {
  node.addEventListener(type, event => { Promise.resolve().then(() => fn(event)).catch(report); });
}
function click(id, fn) { listen($(id),'click',fn); }
function button(text, fn, cls = 'btn secondary small') {
  const b = elem('button',text,cls); b.type = 'button'; listen(b,'click',fn); return b;
}
function field(text,node) { const label = elem('label',text,'field'); label.append(node); return label; }
function select(choices) {
  const node = elem('select');
  for (const [value,text] of choices) node.add(new Option(text,value));
  return node;
}
function modal(title, ...nodes) {
  set('dialog-title',title); $('dialog-content').replaceChildren(...nodes);
  if (!$('dialog').open) $('dialog').showModal();
}
function item(title, info, fn) {
  const b = button('',fn,'list-item'), content = elem('span');
  content.append(elem('strong',title),elem('small',info));
  b.append(content,elem('span','→')); return b;
}
async function api(action, body = {}, retryable = false) {
  const key = action + JSON.stringify(body);
  if (retryable) {
    if (!receipts.has(key)) receipts.set(key,crypto.randomUUID());
    body = {...body,requestId:receipts.get(key)};
  }
  const res = await fetch('/api/water/' + action, {method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data = await res.json();
  if (!res.ok) {
    const error = new Error(data.error || 'The lab request failed.');
    error.code = data.code; throw error;
  }
  receipts.delete(key); return data;
}
function press(id, active) { $(id).setAttribute('aria-pressed',String(active)); }
function authMode(mode) {
  s.authMode = mode;
  const enroll = mode === 'enroll';
  press('enroll-select',enroll); press('login-select',!enroll);
  show('enroll-fields',enroll); $('class-code').required = enroll;
  $('password').autocomplete = enroll ? 'new-password' : 'current-password';
  set('auth-title',enroll ? 'Join the lab' : 'Return to the lab');
  set('auth-intro',enroll ? 'Create a class account to save your designs and replay your trials.' : 'Sign in to reopen your designs, evidence and instructor feedback.');
  set('auth-submit',enroll ? 'Join classroom →' : 'Sign in →'); set('auth-message','');
}
function layout() {
  const isProject = !!s.project, review = !!s.submission;
  document.body.classList.toggle('active-workbench',isProject && !s.catalog);
  show('catalog',s.catalog); show('workspace',!s.catalog);
  const showOverview = !s.user || s.catalog;
  show('lab-overview',showOverview);
  if (!showOverview && !$('studio-teaser').paused) $('studio-teaser').pause();
  show('trial-badge',isProject && !s.catalog);
  show('auth-panel',!s.user); show('preview-info',!s.user);
  show('orientation',isProject && !s.catalog && !review && s.user?.role === 'student');
  show('design-panel',isProject && !review); show('camera-card',isProject);
  show('guide-card',isProject && !review); show('replay-card',!!s.run && !s.catalog);
  show('save-project',isProject && !s.catalog && !review);
  show('nav-account',!!s.user); show('nav-projects',!!s.user); show('nav-notebook',!!s.user);
  set('nav-account',s.user?.username || 'Account');
  set('page-title',s.catalog ? (s.user.role === 'instructor' ? 'Classroom projects' : 'My projects') : (s.project?.title || 'Explore the bioreactor lab'));
  set('crumb',s.catalog ? 'Projects' : review ? 'Frozen submission' : isProject ? 'Water commissioning' : 'Lab overview');
  set('page-subtitle',s.catalog ? 'Open a saved design or start a new water trial.' :
    review ? 'Frozen submission · ' + s.submission.username + ' · Revision ' + s.submission.revision :
    isProject ? 'Water commissioning · ' + names[s.design.origin] + ' · Revision ' + s.project.revision :
    'Follow a protein through production, control light for algae, or build an instrument in the water lab.');
  set('save-project',s.saving ? 'Saving…' : s.dirty ? 'Save changes' : 'Saved · r' + (s.project?.revision || 1));
  set('profile-name',names[s.design?.origin || 'distek']);
  show('submit-form',!!s.run && !review);
  show('review-tools',review);
}
function tab(name, focus = false) {
  for (const key of ['program','assembly','experiment']) {
    show(key,key === name);
    $('tab-' + key).setAttribute('aria-selected',String(key === name));
    $('tab-' + key).tabIndex = key === name ? 0 : -1;
  }
  if (focus) $('tab-' + name).focus();
}
function stop() { clearInterval(s.playTimer); s.playTimer = 0; set('play','▷ Play'); }
function readouts() {
  const design = s.replayProject?.design || s.design || preview;
  scene.update(design,s.run?.frames[s.frame]);
  renderReadouts(s.run,s.frame,design,{showPower:$('trace-kind').value === 'power', overlay:$('overlay').checked, readOnly:!!s.submission});
  set('scene-tag',s.run ? 'Trial replay · ' + s.run.frames[s.frame].time_s + ' s' : 'Assembly view');
  set('view-description',s.run ? 'Water · recorded assembly' : 'Water · ' + (s.design?.instrument === 'temperature' ? 'temperature control' : 'external camera'));
  show('recorded-prediction',!!s.run);
  show('quick-replay',!!s.run);
  if (s.run) set('recorded-prediction','Recorded prediction · ' + s.run.prediction);
  set('submission-hint',s.run?.revealed ? 'Submit a frozen copy for instructor review.' : 'Reveal the independent reference before submitting.');
  $('submit-trial').disabled = !s.run?.revealed;
}
function clearTrial() {
  stop(); s.run = null; s.replayProject = null; s.submission = null; s.frame = 0;
  set('review-label',''); $('explanation').value = ''; $('guide-input').value = '';
}
function clearProject() {
  orientation.leave(); clearTimeout(s.timer); clearTrial(); s.project = s.design = s.mastery = null;
  s.dirty = false; s.conflict = false; s.conflictBase = null; s.history = []; s.opening = ''; $('prediction').value = '';
}
function onForm(node, callback) {
  node.addEventListener('submit',async event => {
    event.preventDefault();
    const submitter = event.submitter || node.querySelector('[type=submit]');
    if (submitter?.disabled) return;
    if (submitter) submitter.disabled = true;
    try { await callback(event); } catch (err) { report(err); }
    finally { if (submitter) submitter.disabled = false; }
  });
}
function bindBasics() {
  click('dialog-close',() => $('dialog').close());
  click('enroll-select',() => authMode('enroll')); click('login-select',() => authMode('login'));
  listen($('role'),'change',() => { $('class-code').value = $('role').value === 'student' ? 'LAB' : ''; });
  onForm($('auth-form'),async () => {
    const payload = {username:$('username').value.trim(),password:$('password').value};
    if (s.authMode === 'enroll') Object.assign(payload,{role:$('role').value,classCode:$('class-code').value});
    try {
      const {user} = await api(s.authMode,payload); s.user = user;
      $('password').value = ''; set('auth-message',''); await catalog();
    } catch (err) { set('auth-message',err.message); }
  });
  click('nav-account',() => modal(s.user.username,elem('p',s.user.role + ' · ' + s.user.classId,'muted-copy'),button('Sign out',async () => {
    await save(); await api('logout'); clearProject(); s.user = null; s.catalog = false;
    receipts.clear(); $('dialog').close(); layout(); readouts(); notice(); authMode('login');
  })));
  click('nav-projects',() => catalog()); click('refresh-catalog',() => catalog()); click('nav-notebook',notebook);
  click('orbit-left',() => scene.orbit(-14)); click('orbit-right',() => scene.orbit(14));
  click('zoom-in',() => scene.zoom(1.13)); click('zoom-out',() => scene.zoom(.88)); click('view-reset',scene.reset);
  click('profile-info',() => {
    const d = s.replayProject?.design || s.design || preview;
    const p = s.replayProject || s.project, card = elem('div');
    const nominal = d.origin === 'distek' ? [130,250] : [203.2,305];
    const geometryChanged = d.origin !== 'blank' && (nominal[0] !== d.vesselDiameter_mm || nominal[1] !== d.vesselHeight_mm);
    card.append(elem('p',origins[d.origin],'muted-copy'),
      elem('p',d.origin === 'blank' ? 'Original design · student-defined geometry' : 'Source template · ' + (p?.templateVersion || names[d.origin]),'details-text'),
      elem('p',(geometryChanged ? 'Modified geometry' : 'Teaching geometry') + ' · ' + d.vesselDiameter_mm + ' mm diameter × ' + d.vesselHeight_mm + ' mm height.','details-text'),
      elem('p','Camera height offset · ' + d.cameraHeight_mm + ' mm. Each changed geometry or mount needs a new calibration check.','details-text'));
    if (d.origin === 'cytiva') card.append(elem('p','The holder, viewing window and liner are illustrative. A revision-matched drawing for the Pro bag and measurements through its closed window are pending.','details-text'));
    card.append(elem('p','Optical response, temperature response, mount fit and sight-glass readings use synthetic fixtures. Physical validation needs paired images, independent heights and thermal measurements from the installed rig.','details-text'));
    if (p?.modelCard?.components) {
      card.append(elem('h3','Calibration · saved revision ' + p.revision));
      const dl = elem('dl','','model-calibration');
      for (const [key,component] of Object.entries(p.modelCard.components)) {
        const row = elem('div'); row.append(elem('dt',componentNames[key] || key),elem('dd',component.status));
        if (component.changedFields.length) row.append(elem('dd','Changed · ' + component.changedFields.join(', '),'hint'));
        row.append(elem('dd',component.measurement,'hint')); dl.append(row);
      }
      card.append(dl);
    }
    if (modelSource[d.origin]) {
      const [title,url] = modelSource[d.origin], a = elem('a',title); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      const source = elem('p','','details-text'); source.append(a); card.append(source);
    }
    modal(names[d.origin],card);
  });
}
async function catalog() {
  await save(); const {projects} = await api('projects');
  const submissions = s.user.role === 'instructor' ? (await api('submissions')).submissions : [];
  clearProject(); s.catalog = true; notice(); layout();
  const content = $('catalog-content'); content.replaceChildren();
  if (s.user.role === 'instructor') {
    content.append(elem('h3','Student submissions'));
    if (!submissions.length) content.append(elem('p','Frozen trials will appear here when students submit their evidence.','empty-line'));
    submissions.forEach(sub => content.append(item(sub.title,sub.username + ' · r' + sub.revision + (sub.feedback ? ' · Reviewed' : ' · Ready for review'),() => openSubmission(sub.id))));
    content.append(elem('div','','subtle-line'));
  }
  content.append(elem('h3','Start a project'));
  const grid = elem('div','','project-grid');
  for (const [origin,title] of Object.entries(names)) {
    const b = button('',() => createDialog(origin),'project-option');
    b.append(elem('span',origin === 'blank' ? '＋' : '◇','device-icon'),elem('strong',title),elem('small',origins[origin])); grid.append(b);
  }
  content.append(grid,elem('h3','Saved designs'));
  if (!projects.length) content.append(elem('p','Your saved projects will appear here.','empty-line'));
  for (const p of projects) content.append(item(p.title,names[p.origin] + ' · Revision ' + p.revision,() => openProject(p)));
}
function createDialog(origin) {
  const form = elem('form','','dialog-form'), title = elem('input');
  title.id = 'new-title'; title.required = true; title.maxLength = 100; title.value = origin === 'blank' ? 'My original instrument' : 'Camera level sensor';
  const instrument = select([['camera','Camera level sensor'],['temperature','Water-temperature controller']]);
  const editor = select([['blocks','Visual blocks'],['code','Instrument code']]);
  const strength = select([['Getting started','I am new to this'],['Mechanical design','Mechanical design'],['Electronics and sensing','Electronics and sensing'],['Coding and control','Coding and control'],['Process science','Process science']]);
  let editorWasChosen = false;
  listen(editor,'change',() => { editorWasChosen = true; });
  listen(strength,'change',() => { if (!editorWasChosen) editor.value = strength.value === 'Coding and control' ? 'code' : 'blocks'; });
  const focus = elem('input'); focus.maxLength = 240; focus.placeholder = 'Which question do you want to investigate?';
  const submit = elem('button','Create project →','btn primary-btn'); submit.type = 'submit';
  form.append(elem('p',origins[origin],'muted'),field('Project name',title),field('First instrument',instrument),field('Where do you feel strongest?',strength),field('Preferred editor',editor),field('Your focus (optional)',focus),submit);
  listen(instrument,'change',() => { if (title.value === 'Camera level sensor' || title.value === 'Water-temperature controller') title.value = instrument.selectedOptions[0].text; });
  onForm(form,async () => {
    const design = {origin,instrument:instrument.value,editor:editor.value,strength:strength.value};
    if (focus.value.trim()) design.focus = focus.value.trim();
    const {project} = await api('create',{title:title.value.trim(),design},true);
    $('dialog').close(); await openProject(project);
  });
  modal('Start from ' + names[origin],form);
}

// Drafts survive an interrupted save. Server revisions remain authoritative.
function draftKey(project = s.project) { return 'water-draft/' + s.user.id + '/' + project.id; }
function localGet(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function localSet(key, value) { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key,JSON.stringify(value)); } catch { /* Storage can be disabled in private windows. */ } }
function stash() {
  if (!s.user || !s.project || s.submission) return;
  localSet(draftKey(),s.dirty ? {revision:s.conflictBase ?? s.project.revision,design:s.design} : null);
}
function noteKey(kind, target) { return 'water-note/' + s.user.id + '/' + target + '/' + kind; }
function noteRead(kind,target) { return localGet(noteKey(kind,target)) || ''; }
function noteWrite(kind,target,text) { localSet(noteKey(kind,target),text || null); }
function rule(d) {
  if (d.instrument === 'temperature') return 'heater = thermostat(' + d.target_C + ', ' + d.band_C + ')';
  const lines = ['A = ' + d.feature + '(' + d.regionA + ')'];
  if (d.regionB != null) {
    lines.push('B = ' + (d.featureB || d.feature) + '(' + d.regionB + ')');
    if (d.compareEnabled !== false) lines.push('warn = difference(' + d.threshold_mm + ')');
  }
  return lines.join('\n');
}
// Normalize supported code into exactly the operations exposed by the blocks.
// An incomplete code edit stays in its own editor until it can be mapped.
function codeToBlocks(d) {
  const lines = d.code.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const inside = (v,lo,hi) => Number.isFinite(+v) && +v >= lo && +v <= hi;
  if (d.instrument === 'temperature') {
    const m = lines[0]?.match(/^heater\s*=\s*thermostat\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/);
    return lines.length === 1 && m && inside(m[1],15,50) && inside(m[2],.05,5) ? {target_C:+m[1],band_C:+m[2]} : null;
  }
  const inputs = {}; let difference = null;
  for (const line of lines) {
    const m = line.match(/^([AB])\s*=\s*(edge|bright)\(\s*([\d.]+)\s*\)$/);
    if (m && !inputs[m[1]] && inside(m[3],.05,.95)) { inputs[m[1]] = {center:+m[3],feature:m[2]}; continue; }
    const c = line.match(/^warn\s*=\s*difference\(\s*([\d.]+)\s*\)$/);
    if (!c || difference != null || !inside(c[1],0,100)) return null;
    difference = +c[1];
  }
  if (!inputs.A || (difference != null && !inputs.B)) return null;
  return {regionA:inputs.A.center,feature:inputs.A.feature,regionB:inputs.B?.center ?? null,
    featureB:inputs.B && inputs.B.feature !== inputs.A.feature ? inputs.B.feature : null,
    compareEnabled:!inputs.B || difference != null,threshold_mm:difference ?? d.threshold_mm};
}
function switchEditor(which) {
  if (which === s.design.editor) return;
  if (which === 'code') s.design.code = rule(s.design);
  else {
    const mapped = codeToBlocks(s.design);
    if (!mapped) { notice('This rule cannot be represented yet. Finish or correct the code before opening it as blocks.','error'); return; }
    Object.assign(s.design,mapped);
  }
  s.design.editor = which; changed();
}
function syncEditor() {
  const d = s.design; if (!d) return;
  for (const n of all('[data-field]')) n.value = d[n.dataset.field] ?? '';
  for (const n of all('[data-mount]')) n.value = d.mount[n.dataset.mount];
  for (const n of all('[data-cal]')) n.value = d.calibration[n.dataset.cal];
  for (const n of all('[data-part]')) n.checked = d.assembly[n.dataset.part];
  const hasB = d.regionB != null, blocks = d.editor === 'blocks', camera = d.instrument === 'camera';
  show('region-b-label',hasB); show('b-fields',hasB); $('enable-b').checked = hasB;
  $('enable-warning').checked = d.compareEnabled !== false; show('threshold-field',d.compareEnabled !== false);
  set('signal-output',hasB ? (d.compareEnabled === false ? 'Heights' : 'Compare') : 'Height');
  press('blocks-mode',blocks); press('code-mode',!blocks);
  show('blocks-editor',blocks); show('code-editor',!blocks); show('camera-blocks',camera); show('heater-blocks',!camera);
  set('reference-instrument',camera ? 'Your camera advises. The reference thermostat operates the heater.' : 'Your controller operates the heater. The reference camera reports level.');
  set('code-help',camera ? 'Use A = edge(0.3) or A = bright(0.3). Add B and warn = difference(mm) when your design calls for a comparison. Code runs when this editor is selected.' : 'Use heater = thermostat(target, half_band). Values are in °C. Code runs when this editor is selected.');
  const slot = d.mount.slot_mm + d.mount.kerf_mm, fit = slot - d.mount.stock_mm;
  const removable = fit >= -.000001 && d.mount.clearance_mm >= 0;
  set('fit-output','Finished slot ' + slot.toFixed(2) + ' mm · Fit ' + fit.toFixed(2) + ' mm · ' + (removable ? 'Removable' : 'Removal blocked'));
  show('blank-assembly',d.origin === 'blank');
  set('geometry-title',d.origin === 'blank' ? 'Original vessel and connections' : 'Personal fork · vessel dimensions');
  const capacity = Math.PI * (d.vesselDiameter_mm/2)**2 * d.vesselHeight_mm/1e6;
  const max = Math.min(capacity,d.origin === 'cytiva' ? 10 : d.origin === 'distek' ? 2 : capacity);
  $('fill').max = max; $('fill').min = Math.min(max,d.origin === 'cytiva' ? 4.5 : d.origin === 'distek' ? .95 : .1);
}
function changed() {
  if (s.run) { clearTrial(); readouts(); }
  s.dirty = true; stash(); syncEditor(); layout(); readouts();
  clearTimeout(s.timer); s.timer = setTimeout(() => save().catch(report),850);
}
async function save() {
  clearTimeout(s.timer);
  if (s.saving) await s.saving;
  if (!s.project || !s.dirty || s.submission) return;
  if (s.conflict) { await resolveConflict(); throw Error('Choose the latest revision or keep your work in a new project.'); }
  const current = s.project, design = clone(s.design);
  const command = api('save',{projectId:current.id,baseRevision:current.revision,design},true);
  s.saving = command; layout();
  try {
    const {project} = await command;
    if (s.project?.id === project.id) {
      s.project = project; s.dirty = JSON.stringify(s.design) !== JSON.stringify(design);
      stash(); s.history = []; s.mastery = null; renderGuide();
    }
  } catch (err) {
    if (err.code === 'stale_revision') await resolveConflict();
    throw err;
  } finally {
    if (s.saving === command) s.saving = null;
    layout();
  }
  if (s.dirty) await save();
}
async function resolveConflict() {
  s.conflict = true;
  s.conflictBase ??= s.project.revision;
  const {projects} = await api('projects'); const latest = projects.find(p => p.id === s.project.id);
  if (!latest) return;
  const control = elem('div','','dialog-actions');
  control.append(button('Open latest revision',async () => {
    localSet(draftKey(),null); $('dialog').close(); await openProject(latest,false);
  }),button('Keep my work as a new project',async () => {
    const {project} = await api('create',{title:(s.project.title + ' (copy)').slice(0,100),design:s.design},true);
    localSet(draftKey(),null); $('dialog').close(); await openProject(project,false);
  }));
  modal('A newer revision exists',elem('p','Your local edits are saved on this browser. Choose which design to open.','muted-copy'),control);
}
async function openProject(project,restore = true) {
  clearProject(); s.project = project; s.design = clone(project.design); s.catalog = false;
  const draft = restore ? localGet(draftKey()) : null;
  if (draft?.design) { s.design = draft.design; s.dirty = true; }
  $('prediction').value = noteRead('prediction',project.id);
  $('guide-input').value = noteRead('guide',project.id); $('intervention').value = ''; interventionUI();
  $('trial-mode').value = 'practice'; show('practice-condition-field',true); $('practice-condition').value = 'normal';
  scene.reset(); tab('program'); layout(); syncEditor(); readouts(); renderGuide(); notice();
  orientation.enter(s.user);
  if (draft && draft.revision !== project.revision) { s.conflictBase = draft.revision; await resolveConflict(); return; }
  if (draft) notice('Unsaved changes were recovered on this browser.');
  await refreshHistory();
}
function bindDesign() {
  for (const [key,text] of Object.entries(parts)) {
    const box = elem('input'); box.type = 'checkbox'; box.dataset.part = key;
    const label = elem('label','','check'); label.append(box,document.createTextNode(text)); $('ports').append(label);
    listen(box,'change',() => { s.design.assembly[key] = box.checked; changed(); });
  }
  const tabs = ['program','assembly','experiment'];
  for (const [i,name] of tabs.entries()) {
    click('tab-' + name,() => tab(name));
    $('tab-' + name).addEventListener('keydown',event => {
      const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (offset) { event.preventDefault(); tab(tabs[(i + 3 + offset) % 3],true); }
    });
  }
  all('[data-tab-to]').forEach(n => listen(n,'click',() => tab(n.dataset.tabTo,true)));
  click('blocks-mode',() => switchEditor('blocks')); click('code-mode',() => switchEditor('code'));
  click('save-project',async () => { await save(); notice('Revision ' + s.project.revision + ' is saved.'); });
  for (const node of all('[data-field],[data-mount],[data-cal]')) {
    listen(node,node.id === 'code-src' ? 'input' : 'change',() => {
      if (!node.reportValidity() || (node.type === 'number' && !Number.isFinite(node.valueAsNumber))) return;
      const value = node.type === 'number' ? node.valueAsNumber : node.value;
      if (node.dataset.mount) s.design.mount[node.dataset.mount] = value;
      else if (node.dataset.cal) s.design.calibration[node.dataset.cal] = value;
      else if (node.dataset.field === 'instrument' && s.design.instrument !== value) {
        noteWrite('code-' + s.design.instrument,s.project.id,s.design.code);
        s.design.instrument = value; s.design.code = noteRead('code-' + value,s.project.id) || rule(s.design);
      } else s.design[node.dataset.field] = node.dataset.field === 'featureB' && !value ? null : value;
      changed();
    });
  }
  listen($('enable-b'),'change',() => { s.design.regionB = $('enable-b').checked ? .7 : null; changed(); });
  listen($('enable-warning'),'change',() => { s.design.compareEnabled = $('enable-warning').checked; changed(); });
}
function interventionUI() {
  const type = $('intervention').value;
  show('intervention-fields',!!type); show('event-value-field',type !== 'service');
  if (type === 'lamp') { set('event-value-label','New lamp position (0–100)'); $('event-value').value = 75; $('event-value').min = 0; $('event-value').max = 100; }
  if (type === 'fill') { set('event-value-label','Signed change in water (L)'); $('event-value').value = .15; $('event-value').min = -10; $('event-value').max = 10; }
}
function showRun(run, project, submission = null) {
  stop(); s.run = run; s.replayProject = project; s.frame = 0; s.submission = submission;
  if (submission) orientation.leave();
  $('explanation').value = submission?.explanation || noteRead('explanation',run.id);
  if (submission) {
    set('review-label','Student explanation · ' + submission.explanation);
    set('review-action',s.user.role === 'instructor' ? 'Review evidence' : 'Instructor feedback');
  }
  layout(); readouts();
}
function bindTrials() {
  click('quick-replay',() => { $('scrub').focus(); $('replay-card').scrollIntoView({block:'center'}); });
  listen($('intervention'),'change',interventionUI); listen($('trial-mode'),'change',() => show('practice-condition-field',$('trial-mode').value === 'practice'));
  click('run-trial',async () => {
    const prediction = $('prediction').value.trim();
    if (!prediction) { $('prediction').focus(); notice('Write your prediction before running the trial.','error'); return; }
    await save();
    const type = $('intervention').value, mode = $('trial-mode').value;
    if (type && (!$('event-time').reportValidity() || (type !== 'service' && !$('event-value').reportValidity()))) return;
    const interventions = type ? [{time_s:$('event-time').valueAsNumber,type,value:type === 'service' ? 0 : $('event-value').valueAsNumber}] : [];
    const body = {projectId:s.project.id,revision:s.project.revision,prediction,mode,interventions};
    if (mode === 'practice') body.practiceCondition = $('practice-condition').value;
    $('run-trial').disabled = true;
    try {
      const {run} = await api('run',body,true);
      if (s.project?.id !== run.projectId || s.project.revision !== run.revision || s.dirty) return;
      showRun(run,clone(s.project)); notice('Trial recorded. Inspect the frame, play the trace or reveal the independent reference.');
      await refreshHistory();
    } finally { $('run-trial').disabled = false; }
  });
  click('reveal-reference',async () => {
    const id = s.run.id;
    const {run} = await api('reveal',{runId:id}); if (s.run?.id !== id) return;
    s.run = run; readouts(); notice('Reference released for this run. Compare it with the frame at the same time.');
  });
  listen($('scrub'),'input',() => { stop(); s.frame = +$('scrub').value; readouts(); });
  listen($('trace-kind'),'change',readouts); listen($('overlay'),'change',readouts);
  click('play',() => {
    if (s.playTimer) { stop(); return; }
    if (s.frame >= s.run.frames.length - 1) s.frame = 0;
    set('play','Ⅱ Pause'); readouts();
    s.playTimer = setInterval(() => {
      if (!s.run || s.frame >= s.run.frames.length - 1) { stop(); return; }
      s.frame += 1; readouts();
    },350);
  });
  for (const id of ['prediction','explanation','guide-input']) {
    listen($(id),'input',() => {
      const kind = id === 'guide-input' ? 'guide' : id;
      const key = id === 'explanation' ? s.run?.id : s.project?.id;
      if (key) noteWrite(kind,key,$(id).value);
    });
  }
  onForm($('submit-form'),async () => {
    const id = s.run.id, explanation = $('explanation').value.trim();
    const {submission} = await api('submit',{runId:id,explanation},true);
    if (s.run?.id !== id) return;
    noteWrite('explanation',id,''); notice('Trial submitted. The frozen copy is in your notebook.'); await refreshHistory();
    modal('Trial submitted',elem('p',submission.title + ' · Revision ' + submission.revision,'muted-copy'),button('Open frozen submission',async () => { $('dialog').close(); await openSubmission(submission.id); }));
  });
}

function renderGuide() {
  const box = $('guide-log'); box.replaceChildren();
  const provider = s.history.findLast(msg => msg.role === 'guide')?.provider;
  set('guide-provider',provider === 'local-fallback' ? 'CLI unavailable · local guide' :
    provider === 'codex-cli' ? 'Codex CLI · reviewed prompts' : 'Local guide');
  for (const msg of s.history) {
    const row = elem('div','','chat-turn' + (msg.role === 'student' ? ' student' : ''));
    const label = msg.role === 'student' ? 'You · ' + ({priorIdea:'prior idea',idea:'idea request'}[msg.kind] || msg.kind) : (msg.assisted ? 'Guide · assisted hint' : 'Guide');
    row.append(elem('strong',label),document.createTextNode(msg.text)); box.append(row);
  }
  if (s.history.at(-1)?.action === 'hypothesis') {
    box.append(button('Keep my own investigation',() => sendGuide('question','No thanks. I will stick with my investigation.')));
  }
  if (!s.history.length) {
    const opening = s.design?.instrument === 'temperature' ? 'How would you tell when the water needs heat?' : 'Which feature in a camera frame would you choose to represent the waterline?';
    box.append(elem('p',s.opening || opening,'chat-turn'));
  }
  box.scrollTop = box.scrollHeight;
}
async function refreshHistory() {
  if (!s.project || s.submission) return;
  const projectId = s.project.id, revision = s.run?.revision || s.project.revision;
  const {history,mastery,opening} = await api('history',{projectId,revision});
  if (projectId !== s.project?.id || revision !== (s.run?.revision || s.project?.revision)) return;
  s.history = history; s.mastery = mastery; s.opening = opening || ''; renderGuide();
}
function bindGuide() {
  onForm($('guide-form'),async () => {
    const message = $('guide-input').value.trim(), kind = $('guide-kind').value;
    if (!message) return;
    const projectId = s.project.id;
    await sendGuide(kind,message);
    if (s.project?.id === projectId && $('guide-input').value.trim() === message) {
      $('guide-input').value = ''; noteWrite('guide',projectId,'');
    }
  });
}
async function sendGuide(kind,message) {
  await save();
  const projectId = s.project.id;
  await api('guide',{projectId,runId:s.run?.id,frameIndex:s.run ? s.frame : undefined,kind,message});
  if (s.project?.id === projectId) await refreshHistory();
}
function masterySummary(mastery) {
  if (!mastery) return elem('p','No assessment is available for this revision.','muted-copy');
  const list = elem('ul','','milestones');
  for (const [key,label] of Object.entries(criteria)) {
    const done = !!mastery.criteria?.[key];
    list.append(elem('li',label + ' · ' + (done ? 'Evidenced' : 'Evidence pending')));
  }
  return list;
}
async function openSubmission(id) {
  await save(); const {submission,project,run} = await api('replay',{submissionId:id});
  clearProject(); s.project = project; s.design = clone(project.design); s.catalog = false;
  $('dialog').close(); showRun(run,project,submission); notice();
}
function reviewDetails() {
  const sub = s.submission;
  const box = elem('div');
  const d = s.replayProject.design, assembly = elem('details');
  assembly.append(elem('summary','Submitted instrument, assembly and run'),elem('p',names[d.origin] + ' · ' + s.run.version + ' · r' + s.run.revision,'muted-copy'),
    elem('p',d.instrument + ' · ' + d.editor + ' · ' + d.fill_L + ' L initial fill · lamp ' + d.lamp + ' · camera offset ' + d.cameraHeight_mm + ' mm','details-text'),
    elem('pre',d.editor === 'code' ? d.code : rule(d),'rule-inspect'),
    elem('p','Mount · ' + d.mount.stock_mm + ' mm stock, ' + d.mount.slot_mm + ' mm drawn slot, ' + d.mount.kerf_mm + ' mm kerf and ' + d.mount.clearance_mm + ' mm service clearance.','details-text'),
    elem('p','Recorded trace · ' + s.run.traceHash,'trace-hash'));
  box.append(elem('h3','Student explanation'),elem('p',sub.explanation,'muted-copy'),assembly,
    elem('h3','Assessment at submission'),masterySummary(sub.mastery),elem('h3','Instructor feedback'));
  for (const review of sub.reviews || []) {
    const text = (review.criteria || []).map(k => criteria[k]).join(' · ');
    box.append(elem('p',review.feedback,'details-text'));
    if (text) box.append(elem('small',text,'hint'));
  }
  if (!sub.reviews?.length) box.append(elem('p','Feedback is pending.','muted-copy'));
  if (s.user.role === 'instructor') {
    box.append(button('Open an editable review copy',async () => {
      const {project} = await api('create',{title:(sub.title + ' · instructor copy').slice(0,100),design:s.replayProject.design},true);
      $('dialog').close(); await openProject(project); notice('Saved an instructor-owned copy of submission revision ' + sub.revision + '.');
    }));
    const form = elem('form','','dialog-form'), feedback = elem('textarea'); feedback.required = true; feedback.maxLength = 4200;
    const group = elem('fieldset'); group.append(elem('legend','Criteria evidenced in this run'));
    for (const [key,label] of Object.entries(criteria)) {
      const check = elem('input'); check.type = 'checkbox'; check.value = key;
      const l = elem('label','','check'); l.append(check,document.createTextNode(label)); group.append(l);
    }
    const send = elem('button','Save review','btn primary-btn'); send.type = 'submit';
    form.append(group,field('Feedback and evidence for your assessment',feedback),send); box.append(form);
    onForm(form,async () => {
      const selected = [...group.querySelectorAll(':checked')].map(n => n.value);
      const {submission} = await api('review',{submissionId:sub.id,feedback:feedback.value.trim(),criteria:selected});
      s.submission = submission; reviewDetails(); notice('Instructor review saved.');
    });
  }
  modal('Review evidence',box);
}
async function notebook() {
  await save();
  const [subResult,runResult] = await Promise.all([
    api('submissions'),s.project && !s.submission ? api('runs',{projectId:s.project.id}) : Promise.resolve({runs:[]})
  ]);
  const box = elem('div');
  if (s.project && !s.submission) {
    box.append(elem('h3','Current revision · understanding'),masterySummary(s.mastery),
      elem('p','Independent evidence for all four criteria unlocks new hypotheses. Record the ideas you already considered before requesting one.','muted-copy'),
      elem('h3','Trials · ' + s.project.title));
    for (const r of runResult.runs) {
      box.append(item((r.mode === 'blind' ? 'Unfamiliar' : 'Practice') + ' · Revision ' + r.revision,r.prediction + (r.revealed ? ' · Reference released' : ' · Reference sealed'),async () => {
        const {run,project} = await api('getRun',{runId:r.id});
        $('dialog').close(); showRun(run,project); await refreshHistory();
        if (s.project.revision !== run.revision) notice('Showing a recorded trial from revision ' + run.revision + '. The editor contains revision ' + s.project.revision + '.');
      }));
    }
    if (!runResult.runs.length) box.append(elem('p','Record a prediction and run a trial to add evidence here.','empty-line'));
    if (runResult.runs.length > 1) box.append(button('Compare two trials',() => compareTrials(runResult.runs)));
    if (s.run) box.append(button('Return to current assembly',async () => {
      clearTrial(); layout(); readouts(); await refreshHistory(); $('dialog').close(); notice();
    }));
    box.append(elem('div','','subtle-line'));
  }
  box.append(elem('h3',s.user.role === 'instructor' ? 'Class submissions' : 'My submissions'));
  for (const sub of subResult.submissions) box.append(item(sub.title,sub.username + ' · Revision ' + sub.revision + (sub.feedback ? ' · Feedback available' : ' · Submitted'),() => openSubmission(sub.id)));
  if (!subResult.submissions.length) box.append(elem('p','No trials have been submitted yet.','empty-line'));
  modal('Lab notebook',box);
}
function compareTrials(runs) {
  const options = runs.map(r => [r.id,'r' + r.revision + ' · ' + new Date(r.createdAt).toLocaleTimeString() + ' · ' + r.prediction.slice(0,46)]);
  const left = select(options), right = select(options); right.selectedIndex = 1;
  const form = elem('form','','dialog-form'), controls = elem('div','','fields-grid');
  controls.append(field('First trial',left),field('Second trial',right));
  const load = elem('button','Compare','btn primary-btn'); load.type = 'submit';
  const result = elem('div'); form.append(controls,load,result); modal('Compare recorded trials',form);
  onForm(form,async () => {
    if (left.value === right.value) throw Error('Choose two different trials to compare.');
    const [a,b] = await Promise.all([api('getRun',{runId:left.value}),api('getRun',{runId:right.value})]);
    const scrub = elem('input'); scrub.type = 'range'; scrub.min = 0; scrub.max = Math.min(a.run.frames.length,b.run.frames.length) - 1; scrub.value = 0;
    const time = elem('p','','muted-copy'), table = elem('table','','evidence');
    const number = n => n == null ? 'Unavailable' : String(n);
    function draw() {
      const index = Number(scrub.value), x = a.run.frames[index], y = b.run.frames[index];
      time.textContent = 'Aligned time · ' + x.time_s + ' s'; table.replaceChildren();
      const labels = ['Measurement','First trial · r' + a.run.revision,'Second trial · r' + b.run.revision];
      const header = table.insertRow();
      for (const label of labels) { const th = elem('th',label); th.scope = 'col'; header.append(th); }
      const value = (name,l,r) => {
        const row = table.insertRow(); const th = elem('th',name); th.scope = 'row'; row.append(th);
        row.insertCell().textContent = number(l); row.insertCell().textContent = number(r);
      };
      value('Region A (mm)',x.regionA_mm,y.regionA_mm);
      value('Sight glass (mm)',a.run.references?.[index].level_mm ?? 'Sealed',b.run.references?.[index].level_mm ?? 'Sealed');
      value('Advisory',x.warning,y.warning); value('Measured temperature (°C)',x.temperature_C,y.temperature_C);
      value('Applied power (W)',x.appliedPower_W,y.appliedPower_W);
      value('Camera height offset (mm)',a.project.design.cameraHeight_mm,b.project.design.cameraHeight_mm);
      value('Initial fill (L)',a.project.design.fill_L,b.project.design.fill_L);
    }
    result.replaceChildren(field('Compare at time',scrub),time,table); scrub.addEventListener('input',draw); draw();
  });
}
async function start() {
  bindBasics(); bindDesign(); bindTrials(); bindGuide(); click('review-action',reviewDetails);
  authMode('enroll'); layout(); readouts();
  const {user} = await api('session'); s.user = user;
  if (user) await catalog();
}
function createOrientation() {
  const audio = $('orientation-audio');
  const play = $('orientation-play');
  const track = audio.textTracks[0];
  const attempted = new Set();
  let listener = null;
  const preference = (key,id = listener) => 'water-orientation/' + id + '/v1/' + key;
  function status(text) { set('orientation-status',text); }
  function buttonState() {
    const playing = !audio.paused && !audio.ended;
    play.textContent = playing ? 'Ⅱ Pause' : '▷ Play';
    play.setAttribute('aria-label',playing ? 'Pause orientation' : 'Play orientation');
    press('orientation-mute',audio.muted);
    set('orientation-mute',audio.muted ? 'Unmute' : 'Mute');
  }
  function caption() {
    const text = Array.from(track?.activeCues || [],cue => cue.text).join(' ');
    set('orientation-caption',text); show('orientation-caption',!!listener && !!text && !audio.paused);
  }
  async function playRecording(rewind = false) {
    const id = listener; if (!id) return;
    try {
      if (rewind || audio.ended) audio.currentTime = 0;
      if (track) track.mode = 'hidden';
      await audio.play();
    } catch (error) {
      if (listener !== id || error.name === 'AbortError') return;
      status(error.name === 'NotAllowedError' ? 'Press Play to hear the introduction.' : 'Audio unavailable. You can read the transcript.');
      buttonState();
    }
  }
  listen(play,'click',() => { if (audio.paused || audio.ended) return playRecording(); audio.pause(); });
  click('orientation-restart',() => playRecording(true));
  click('orientation-mute',() => {
    if (!listener) return;
    audio.muted = !audio.muted; localSet(preference('muted'),audio.muted);
    buttonState();
    status(audio.muted ? 'Sound muted' : audio.paused ? 'Sound on · press Play to listen.' : 'Playing introduction');
  });
  audio.addEventListener('playing',() => {
    if (!listener) { audio.pause(); return; }
    if (!audio.muted) localSet(preference('heard'),true);
    status(audio.muted ? 'Playing with sound muted' : 'Playing introduction');
    buttonState(); caption();
  });
  audio.addEventListener('pause',() => {
    if (listener && !audio.ended) status('Introduction paused');
    buttonState(); caption();
  });
  audio.addEventListener('ended',() => {
    if (listener) status('Introduction complete · replay anytime.');
    buttonState(); caption();
  });
  audio.addEventListener('error',() => {
    if (listener) status('Audio unavailable. You can read the transcript.');
    buttonState(); caption();
  });
  track?.addEventListener('cuechange',caption);
  return {
    enter(user) {
      if (user?.role !== 'student') return;
      listener = user.id; audio.muted = !!localGet(preference('muted'));
      const heard = !!localGet(preference('heard'));
      status(audio.muted ? 'Sound muted' : heard ? 'Recorded introduction · replay anytime.' : 'Recorded introduction');
      buttonState();
      if (!heard && !audio.muted && !attempted.has(listener)) {
        attempted.add(listener);
        void playRecording();
      }
    },
    leave() {
      listener = null;
      audio.pause();
      if (audio.currentTime) audio.currentTime = 0;
      $('orientation-transcript').open = false;
      show('orientation-caption',false);
    }
  };
}
const orientation = createOrientation();
window.addEventListener('offline',() => notice('Connection lost. Your unsent edits and predictions are saved on this browser.','error'));
window.addEventListener('online',async () => {
  if (!s.user) { notice('Connection restored.'); return; }
  try { await save(); notice('Connection restored. Your saved revision is available.'); }
  catch (err) { report(err); }
});
start().catch(report);
