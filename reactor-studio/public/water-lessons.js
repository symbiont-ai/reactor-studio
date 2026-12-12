import {reactorPath} from "./water-reactor-routes.js";
import {createLessonGuidance, restoreCoaching} from "./water-lesson-guidance.js";

const el = id => document.getElementById(id);
const levels = ["Novice", "Intermediate", "Advanced"];
const claimFields = ["target", "predicted", "earlyU", "lateU", "stop", "observed", "verdict"];
const targetOutcomes = {early:"Only the earlier stop", late:"Only the later stop", both:"Both stops", neither:"Neither stop"};
const harvestOutcomes = {more:"More", less:"Less", same:"The same amount"};

function emptyDraft() {
  return {answer:"", note:"", plan:"", evidence:[], completed:false};
}

function validObservation(row) {
  if (!row || typeof row.runId !== "string" || typeof row.harvested !== "boolean") return false;
  if (!Number.isInteger(row.progress) || row.progress < 0 || row.progress > 100) return false;
  return ["volumeL", "vesselU", "collectedL", "collectedU", "feedL"].every(key => Number.isFinite(row[key])) &&
    (row.titerUPerL === null || Number.isFinite(row.titerUPerL)) &&
    (row.sample === null || (row.sample?.progress === row.progress &&
      (row.sample.status === "unavailable" || Number.isFinite(row.sample.readingUPerL))));
}

function restoreDraft(saved, lesson) {
  const draft = emptyDraft();
  draft.coaching = restoreCoaching(saved?.coaching);
  if (lesson.capstone) for (const key of claimFields) draft[key] = "";
  if (!saved || typeof saved !== "object") return draft;
  const strings = lesson.capstone ? ["answer", "note", "plan", ...claimFields] : ["answer", "note", "plan"];
  for (const key of strings) {
    if (typeof saved[key] === "string") draft[key] = saved[key];
  }
  if (Array.isArray(saved.evidence)) draft.evidence = saved.evidence.filter(validObservation);
  draft.completed = saved.completed === true;
  return draft;
}

function sampleText(sample) {
  if (!sample) return "No sample taken";
  if (sample.status === "unavailable") return "Harvest pool empty";
  const measured = sample.detection === "below-range" ? "< 0.5" : sample.readingUPerL.toFixed(1);
  return (sample.site === "vessel" ? "Vessel · " : "Pool · ") + measured + " U/L";
}

function setupFirstLessonGuide(device, checkIn, setIndependent) {
  const panel = el("lesson-guide");
  const prompt = el("lesson-guide-prompt");
  const stage = el("lesson-guide-stage");
  const toggle = el("lesson-guide-toggle");
  const instructions = el("lesson-instructions-toggle");
  const procedure = el("lesson-procedure-toggle");
  const task = device === "distek"
    ? "Choose a point during feeding. Capture an observation that shows where the protein is."
    : "Choose two points during collection. Capture both observations and use them to explain what changed.";
  let currentLesson;
  let coachingMode = "quiet";
  let wantsGuidance = null;
  let promptIndex = 0;
  let instructionsOpen = false;

  function render() {
    const support = checkIn.support();
    const ongoing = coachingMode !== "quiet";
    const active = !ongoing && currentLesson === checkIn.firstLessonId && support.mode !== "standard";
    panel.hidden = !active;
    panel.dataset.mode = "standard";
    procedure.hidden = !ongoing;
    procedure.textContent = instructionsOpen ? "Hide lesson instructions" : "Show lesson instructions";
    procedure.setAttribute("aria-expanded", String(instructionsOpen));
    el("lesson-brief").hidden = el("lesson-steps").hidden = (active || ongoing) && !instructionsOpen;
    if (!active) return;

    const prompts = support.missed.length ? support.missed : checkIn.questions;
    const guided = wantsGuidance ?? (support.mode !== "independent");
    panel.dataset.mode = guided ? (prompts.length === 1 ? "focused" : "guided") : "independent";
    el("lesson-guide-heading").textContent = guided
      ? (prompts.length === 1 ? "A question to investigate" : "Take one question at a time")
      : "Try the investigation independently";
    el("lesson-guide-task").textContent = task;
    const question = prompts[promptIndex];
    prompt.hidden = !guided;
    prompt.dataset.concept = guided ? question.id : "";
    el("lesson-guide-cue").textContent = guided ? question.help : "";
    el("lesson-guide-action").textContent = guided ? question.step : "";
    stage.hidden = !guided || prompts.length < 2;
    stage.textContent = promptIndex === 0 ? "Next prompt" : "Previous prompt";
    toggle.textContent = guided ? "Work independently" : "Ask for guidance";
    toggle.setAttribute("aria-expanded", String(guided));
    instructions.textContent = instructionsOpen ? "Hide lesson instructions" : "Show lesson instructions";
    instructions.setAttribute("aria-expanded", String(instructionsOpen));
  }

  stage.addEventListener("click", () => {
    promptIndex = promptIndex === 0 ? 1 : 0;
    render();
  });
  toggle.addEventListener("click", () => {
    wantsGuidance = prompt.hidden;
    setIndependent(!wantsGuidance);
    render();
  });
  for (const button of [procedure, instructions]) button.addEventListener("click", () => {
    instructionsOpen = !instructionsOpen;
    render();
  });
  checkIn.subscribe(() => {
    wantsGuidance = null;
    promptIndex = 0;
    instructionsOpen = false;
    render();
  });
  return (lesson, mode) => {
    if (currentLesson !== lesson.id || (coachingMode === "quiet") !== (mode === "quiet")) instructionsOpen = false;
    if (currentLesson !== lesson.id) { wantsGuidance = null; promptIndex = 0; }
    currentLesson = lesson.id;
    coachingMode = mode;
    render();
  };
}

export function openDeviceLessons({device, deviceName, lessons, lessonId, startedRun, capture, checkIn, storage}) {
  const picker = el("lesson-select");
  const drafts = new Map(lessons.map(item => {
    const saved = storage.read(item.id);
    const draft = restoreDraft(saved, item);
    const legacyHarvest = item.harvestComparison && saved && typeof saved.predicted !== "string";
    // Keep older trials in the notebook. A new prediction cannot precede those results.
    if (legacyHarvest || (item.capstone && item.planIssue(draft) && draft.evidence.some(row => !row.priorPlan))) {
      draft.evidence.forEach(row => { row.priorPlan = true; });
      draft.completed = false;
      draft.coaching = restoreCoaching(null);
      storage.write(item.id, draft);
    }
    if (draft.completed && (item.check(draft) !== null || (item.capstone && !draft.plan.trim()))) draft.completed = false;
    return [item.id, draft];
  }));
  let lesson;
  let draft;
  let answerField;
  let runSeenBeforePrediction = null;
  const presentGuide = setupFirstLessonGuide(device, checkIn, independent => {
    draft.coaching.paused = independent;
    storage.write(lesson.id, draft);
  });
  const guidance = createLessonGuidance({
    lessons, drafts, save:storage.write, present:presentGuide,
    onExplanation() {
      feedback(completionFeedback(), true);
      showProgress();
    }
  });
  checkIn.subscribe(() => { if (lesson?.id === checkIn.firstLessonId) guidance.refreshIntro(); });

  const harvestComparison = lessons.some(item => item.harvestComparison);
  const outcomes = harvestComparison ? harvestOutcomes : targetOutcomes;
  if (harvestComparison) {
    el("lesson-plan").labels[0].textContent = "What question will you test?";
    el("claim-predicted").labels[0].textContent = "Compared with the earlier harvest, how much protein do you predict the later receiver will collect?";
    el("claim-observed").labels[0].textContent = "Compared with the earlier harvest, how much protein did the later receiver collect?";
    el("claim-instructions").textContent = "Cite the Collected readings from your earliest and latest qualifying transfers. Enter each receiver amount in U to one decimal place.";
    el("claim-target-field").hidden = true;
    el("claim-stop-field").hidden = true;
  }
  for (const key of ["predicted", "observed"]) {
    const select = el("claim-" + key);
    select.append(new Option(key === "predicted" ? "Choose a prediction" : "Choose an outcome", ""));
    for (const [value, label] of Object.entries(outcomes)) select.append(new Option(label, value));
  }
  for (const level of levels) {
    const group = document.createElement("optgroup");
    group.label = level;
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = level;
    section.append(heading);
    for (const item of lessons.filter(entry => entry.level === level)) {
      group.append(new Option(item.title, item.id));
      const link = document.createElement("a");
      link.href = reactorPath(device, true, item.id);
      link.textContent = item.title;
      link.addEventListener("click", event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        el("lesson-outline").open = false;
        loadLesson(item, true);
      });
      const goal = document.createElement("p");
      goal.textContent = item.objective;
      section.append(link, goal);
    }
    el("lesson-outline").querySelector("div").append(section);
    picker.append(group);
  }
  function showProgress() {
    const done = [...drafts.values()].filter(item => item.completed).length;
    el("lesson-progress").textContent = done + " of " + lessons.length + " lessons completed" +
      (done === lessons.length ? " · Path complete" : " · Choose any starting level");
    for (const [index, option] of [...picker.options].entries()) {
      const item = lessons[index];
      option.textContent = item.title + (drafts.get(item.id).completed ? " ✓" : "");
    }
    el("lesson-next").hidden = !draft.completed || lesson === lessons.at(-1);
    const extension = el("lesson-extension");
    extension.hidden = !lesson.extension || !guidance.explained();
    extension.querySelector("p").textContent = extension.hidden ? "" : lesson.extension;
    const locked = Boolean(lesson.capstone && draft.evidence.some(row => !row.priorPlan));
    el("lesson-plan").readOnly = locked;
    let help = locked ? "This plan was recorded before the observations. Remove them to begin a different investigation." :
      "Record what you will compare and what you expect before your first observation.";
    if (lesson.capstone) {
      el("claim-target").readOnly = locked;
      el("claim-predicted").disabled = locked;
      if (!locked) {
        const planFields = lesson.harvestComparison ? "question and prediction" : "target and prediction";
        help = draft.evidence.some(row => row.priorPlan)
          ? "Your earlier work is saved as Prior plan. Set your " + planFields + ", then collect two new trials."
          : "Record your " + planFields + " before starting the first run. If you already explored this run, choose Restart in the workbench.";
      }
      const pair = lesson.pair(draft.evidence);
      const early = pair ? "Earlier stop at " + pair[0].progress + "%" : "Earlier stop";
      const late = pair ? "Later stop at " + pair[1].progress + "%" : "Later stop";
      el("claim-stop").options[1].textContent = early;
      el("claim-stop").options[2].textContent = late;
      el("claim-earlyU").labels[0].textContent = early + " (U)";
      el("claim-lateU").labels[0].textContent = late + " (U)";
      if (draft.completed && pair && lesson.harvestComparison) {
        el("claim-explanation").textContent = "I predicted the later receiver would collect " + harvestOutcomes[draft.predicted].toLowerCase() +
          ". I recorded " + draft.earlyU + " U at " + pair[0].progress + "% and " + draft.lateU + " U at " + pair[1].progress +
          "%. The later receiver collected " + harvestOutcomes[draft.observed].toLowerCase() + ", which " + draft.verdict + " my prediction.";
      } else if (draft.completed && pair) {
        const chosen = pair[draft.stop === "early" ? 0 : 1].progress;
        el("claim-explanation").textContent = "I choose the " + chosen + "% stop. I predicted " + targetOutcomes[draft.predicted].toLowerCase() +
          " would reach " + draft.target + " U. I recorded " + draft.earlyU + " U at " + pair[0].progress + "% and " +
          draft.lateU + " U at " + pair[1].progress + "%. " + targetOutcomes[draft.observed] + " reached my target, which " +
          draft.verdict + " my prediction.";
      }
    }
    el("claim-explanation").hidden = !lesson.capstone || !draft.completed;
    el("lesson-plan-help").textContent = help;
  }
  function feedback(text, passed = false) {
    el("lesson-feedback").textContent = text;
    el("lesson-feedback").dataset.passed = String(passed);
  }
  function changed() {
    if (draft.completed) draft.completed = lesson.check(draft) === null && (!lesson.capstone || Boolean(draft.plan.trim()));
    guidance.edit();
    storage.write(lesson.id, draft);
    feedback(draft.completed ? completionFeedback() : "", draft.completed);
    showProgress();
  }
  function completionFeedback() {
    return guidance.explained() ? lesson.feedback : "Your calculation matches your observations. The lesson is complete.";
  }
  function showEvidence() {
    const body = el("lesson-evidence").tBodies[0];
    body.replaceChildren();
    const runIds = [...new Set(draft.evidence.map(row => row.runId))];
    draft.evidence.forEach((record, index) => {
      const row = body.insertRow();
      const fields = [
        String(runIds.indexOf(record.runId) + 1), record.progress + "% · " + (record.harvested ? "Closed" : "Open") + (record.priorPlan ? " · Prior plan" : ""),
        record.vesselU.toFixed(1) + " U / " + record.volumeL.toFixed(2) + " L",
        record.collectedU.toFixed(1) + " U / " + record.collectedL.toFixed(2) + " L",
        record.feedL.toFixed(2) + " L", record.titerUPerL === null ? "—" : record.titerUPerL.toFixed(1) + " U/L",
        sampleText(record.sample)
      ];
      for (const field of fields) row.insertCell().textContent = field;
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "soft"; remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove observation from run " + fields[0] + " at " + fields[1]);
      remove.addEventListener("click", () => {
        draft.evidence.splice(index, 1);
        changed(); showEvidence();
        el("lesson-capture-status").textContent = "Observation removed.";
      });
      row.insertCell().append(remove);
    });
    el("lesson-empty").hidden = draft.evidence.length > 0;
    el("lesson-evidence").closest(".lesson-table-wrap").hidden = draft.evidence.length === 0;
  }
  function loadLesson(item, focus = false) {
    lesson = item;
    draft = drafts.get(item.id);
    picker.value = item.id;
    const url = new URL(location.href);
    url.pathname = reactorPath(device, true, item.id);
    history.replaceState(history.state, "", url);
    storage.write("last", item.id);
    el("lesson-device").textContent = deviceName;
    el("lesson-level").textContent = item.level + " · Lesson " + (lessons.indexOf(item) + 1) + " of " + lessons.length;
    el("lesson-title").textContent = item.title;
    el("lesson-current").textContent = item.title;
    el("lesson-objective").textContent = item.objective;
    el("lesson-brief").textContent = item.brief;
    el("lesson-question").textContent = item.question;
    const steps = item.steps.map(text => { const li = document.createElement("li"); li.textContent = text; return li; });
    el("lesson-steps").replaceChildren(...steps);
    guidance.open(lesson, draft);
    el("lesson-planning").hidden = !item.capstone;
    el("claim-planning").hidden = !item.capstone;
    el("claim-comparison").hidden = !item.capstone;
    if (item.capstone) for (const key of claimFields) el("claim-" + key).value = draft[key];
    el("lesson-plan").value = draft.plan;
    el("lesson-note").value = draft.note;
    el("lesson-note-field").hidden = Boolean(item.harvestComparison);
    const archive = el("lesson-prior-note");
    archive.open = false;
    archive.hidden = !item.harvestComparison || !draft.note.trim();
    el("lesson-prior-note-text").textContent = archive.hidden ? "" : draft.note;
    el("lesson-note-label").textContent = item.stopComparison ? "Additional reflection (optional)" : "Lab note (optional)";
    const label = document.createElement("label");
    label.htmlFor = "lesson-answer";
    label.textContent = item.choices ? "Your interpretation" : "Your answer (" + item.unit + ")";
    answerField = document.createElement(item.choices ? "select" : "input");
    answerField.id = "lesson-answer";
    answerField.setAttribute("aria-describedby", "lesson-question");
    if (item.choices) {
      answerField.append(new Option("Choose an answer", ""));
      for (const choice of item.choices) answerField.append(new Option(choice, choice));
    } else {
      answerField.type = "number";
      answerField.step = "any";
    }
    answerField.value = draft.answer;
    answerField.addEventListener("input", () => { draft.answer = answerField.value; changed(); });
    el("lesson-input").replaceChildren(label, answerField);
    feedback(draft.completed ? completionFeedback() : "", draft.completed);
    el("lesson-capture-status").textContent = "Capture the cursor’s readings before returning to the lesson.";
    showEvidence(); showProgress();
    if (focus) el("lesson-title").focus();
  }
  picker.addEventListener("change", () => loadLesson(lessons.find(item => item.id === picker.value)));
  el("lesson-plan").addEventListener("input", e => {
    runSeenBeforePrediction = startedRun();
    draft.plan = e.target.value;
    changed();
  });
  el("lesson-note").addEventListener("input", e => { draft.note = e.target.value; changed(); });
  for (const key of claimFields) {
    el("claim-" + key).addEventListener("input", e => {
      if (key === "target" || key === "predicted") runSeenBeforePrediction = startedRun();
      draft[key] = e.target.value;
      changed();
    });
  }
  el("lesson-next").addEventListener("click", () => loadLesson(lessons[lessons.indexOf(lesson) + 1], true));
  el("lesson-capture").addEventListener("click", () => {
    const planIssue = lesson.capstone ? lesson.planIssue(draft) : null;
    if (planIssue) {
      el("lesson-capture-status").textContent = planIssue;
      guidance.failed(planIssue);
      const missingTarget = lesson.stopComparison && (!draft.target || !el("claim-target").validity.valid);
      const focusId = !draft.plan.trim() ? "lesson-plan" : missingTarget ? "claim-target" : "claim-predicted";
      el(focusId).focus(); return;
    }
    if (lesson.capstone && runSeenBeforePrediction && runSeenBeforePrediction === startedRun()) {
      el("lesson-capture-status").textContent = "This run was underway when you set your prediction. Choose Restart to test it in a fresh run.";
      guidance.failed(el("lesson-capture-status").textContent);
      return;
    }
    const record = capture();
    const index = draft.evidence.findIndex(row => row.runId === record.runId && row.progress === record.progress && row.harvested === record.harvested);
    if (index < 0) draft.evidence.push(record);
    else if (JSON.stringify(draft.evidence[index]) === JSON.stringify(record)) {
      el("lesson-capture-status").textContent = "This observation is already saved."; return;
    } else draft.evidence[index] = record;
    changed(); showEvidence();
    el("lesson-capture-status").textContent = "Saved at " + record.progress + "% · " + sampleText(record.sample) + ".";
  });
  el("lesson-check").addEventListener("click", () => {
    const issue = lesson.capstone && !draft.plan.trim() ? "Start by recording the question and prediction you will test." : lesson.check(draft);
    draft.completed = issue === null;
    if (issue) guidance.failed(issue);
    else guidance.passed();
    feedback(issue ?? completionFeedback(), draft.completed);
    showProgress();
  });
  const requested = lessonId || storage.read("last");
  loadLesson(lessons.find(item => item.id === requested) ?? lessons[0]);
  el("device-lessons").hidden = false;
  el("lesson-tools").hidden = false;
}
