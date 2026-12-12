const el = id => document.getElementById(id);

function updateText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function readingDetails(row) {
  const vessel = row.vesselU.toFixed(1) + " U in " + row.volumeL.toFixed(2) + " L";
  const pool = row.collectedU.toFixed(1) + " U in " + row.collectedL.toFixed(2) + " L";
  let details = "The vessel held " + vessel + ". The receiver held " + pool + ".";
  if (row.sample?.status === "available") {
    const amount = row.sample.detection === "below-range" ? "< 0.5" : row.sample.readingUPerL.toFixed(1);
    details += " The " + (row.sample.site === "vessel" ? "vessel" : "pool") + " sample read " + amount + " U/L.";
  } else if (row.sample?.status === "unavailable") {
    details += " The sampler found the harvest pool empty.";
  }
  return details;
}

export function setupLessonCoach({onHint, onLead, onExplain}) {
  const panel = el("lesson-coach");
  const form = el("coach-explain");
  const evidence = el("coach-evidence");
  const meaning = el("coach-meaning");
  const ask = el("coach-ask");
  const lead = el("coach-lead");
  const hintText = el("coach-hint");
  const message = el("coach-message");
  let lessonId;
  let rows = [];

  function showSelection() {
    const row = evidence.value === "" ? null : rows[Number(evidence.value)];
    updateText(el("coach-reading"), row ? readingDetails(row) : "");
    updateText(el("coach-interpretation"), meaning.value ? meaning.selectedOptions[0].textContent : "");
  }

  function renderSelections(draft, choices, switchedLesson) {
    const captures = draft.evidence;
    if (switchedLesson || rows.length !== captures.length || rows.some((row, i) => row !== captures[i])) {
      const previous = evidence.value === "" ? null : rows[Number(evidence.value)];
      rows = captures.slice();
      const runIds = [...new Set(rows.map(row => row.runId))];
      evidence.replaceChildren(new Option("Choose an observation", ""));
      rows.forEach((row, index) => {
        const run = runIds.indexOf(row.runId) + 1;
        const stage = row.harvested ? "closed" : "open";
        const label = "Run " + run + " · " + row.progress + "% " + stage + " · vessel " +
          row.vesselU.toFixed(1) + " U · collected " + row.collectedU.toFixed(1) + " U";
        evidence.add(new Option(label, String(index)));
      });
      const previousIndex = switchedLesson ? -1 : rows.indexOf(previous);
      evidence.value = previousIndex >= 0 ? String(previousIndex) : "";
    }
    const optionsMatch = meaning.options.length === choices.length + 1 &&
      choices.every((choice, i) => choice.id === meaning.options[i + 1].value && choice.label === meaning.options[i + 1].textContent);
    if (switchedLesson || !optionsMatch) {
      const previous = switchedLesson ? "" : meaning.value;
      meaning.replaceChildren(new Option("Choose an interpretation", ""),
        ...choices.map(choice => new Option(choice.label, choice.id)));
      meaning.value = choices.some(choice => choice.id === previous) ? previous : "";
    }
    showSelection();
  }

  ask.addEventListener("click", () => {
    onHint();
    if (ask.hidden && !hintText.hidden) hintText.focus();
  });
  lead.addEventListener("click", () => {
    onLead();
    if (lead.hidden) message.focus();
  });
  evidence.addEventListener("change", showSelection);
  meaning.addEventListener("change", showSelection);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!evidence.value || !meaning.value) return;
    onExplain(Number(evidence.value), meaning.value);
    if (form.hidden) message.focus();
  });

  return function render({lesson, draft, mode, hint, reasoning, explained, explanationFeedback = "",
    suppressHintControl = false, canEscalate = true}) {
    const hasExercise = Boolean(reasoning && !reasoning.automatic && !explained);
    const showHint = mode === "hint" && Boolean(hint);
    const leading = mode === "lead";
    panel.dataset.mode = mode;
    panel.hidden = suppressHintControl && !showHint && !leading && !hasExercise;
    ask.hidden = (suppressHintControl && mode === "quiet") || (showHint && !canEscalate);
    updateText(ask, showHint ? "Ask for another hint" : "Ask for a hint");
    lead.hidden = !showHint;
    updateText(hintText, showHint ? hint : "");
    hintText.hidden = !showHint;
    let invitation = "";
    if (leading) {
      invitation = "You lead the next investigation. What question would you like to test?";
      if (explained) invitation = lesson.harvestComparison
        ? "Your measured harvests and verdict agree. What would you test next?"
        : "Your explanation fits your observations. What would you test next?";
    }
    updateText(message, invitation);
    form.hidden = !hasExercise;
    const switchedLesson = lessonId !== lesson.id;
    if (hasExercise) {
      updateText(el("coach-explain-prompt"), reasoning.prompt);
      renderSelections(draft, reasoning.choices, switchedLesson);
    } else if (switchedLesson) {
      rows = [];
      evidence.replaceChildren();
      meaning.replaceChildren();
    }
    updateText(el("coach-explain-feedback"), hasExercise ? explanationFeedback : "");
    lessonId = lesson.id;
  };
}
