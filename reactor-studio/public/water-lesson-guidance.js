import {setupLessonCoach} from "./water-lesson-coach.js";
import {reasoningFor} from "./water-lesson-reasoning.js";

// The first hint invites an observation. The second uses the lesson's existing,
// more specific hint. Numerical results always come from the student's run.
const questions = {
  "trace-protein": "Which two counters would tell you where the protein is while feed is entering?",
  "low-sample": "Look at your earliest sample. Did the instrument report a concentration, or a limit on what it could measure?",
  "batch-inventory": "Which two readings from one sample would help you move from units per liter to units in the vessel?",
  "batch-transfer": "Which readings on either side of the transfer would let you account for the protein that left the vessel?",
  "level-proxy": "Can you find a pair of observations where the camera would see the same level? What else could you compare?",
  "compare-harvests": "Which observations would let someone compare your two harvest decisions under the same conditions?",
  "flow-paths": "Follow the return line, then look at both liquid volumes. Which change could you check in a second observation?",
  "first-harvest-sample": "What was physically in the bag each time you asked the sampler for a reading?",
  "pooled-inventory": "Which sample belongs to the bag volume you are using? Look at their positions in the run.",
  "close-the-collection": "At closure, where can you still find antibody? Which of those amounts belongs in the total?",
  "interval-concentration": "Mark the beginning and end of your interval. What entered the bag between those observations?",
  "stopping-rule": "Compare each tested stop with the target you wrote down. Which readings would let another student check your claim?"
};

export function restoreCoaching(saved) {
  return {
    depth: [1, 2].includes(saved?.depth) ? saved.depth : 0,
    paused: saved?.paused === true,
    attempt: typeof saved?.attempt === "string" ? saved.attempt : "",
    at: Number.isFinite(saved?.at) ? saved.at : 0,
    proof: typeof saved?.proof?.row === "string" && typeof saved.proof.choice === "string" ? saved.proof : null
  };
}

const rowKey = row => JSON.stringify([row.runId, row.progress, row.harvested]);

function hasExplanation(draft, reasoning) {
  if (!reasoning) return false;
  if (reasoning.automatic) return true;
  const proof = draft.coaching.proof;
  const row = proof && draft.evidence.find(record => rowKey(record) === proof.row);
  return Boolean(row && reasoning.accepts(row, proof.choice));
}

// Keep a compact signature of the work actually submitted. Repeating a click
// or typing in an optional journal field supplies no new evidence of difficulty.
function attemptKey(lesson, draft, issue) {
  const fields = [issue, draft.answer, draft.evidence];
  if (lesson.capstone) fields.push(draft.plan);
  if (lesson.capstone) fields.push(draft.predicted, draft.earlyU, draft.lateU, draft.observed, draft.verdict);
  if (lesson.stopComparison) fields.push(draft.target, draft.stop);
  let hash = 2166136261;
  for (const char of JSON.stringify(fields)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash.toString(36);
}

export function createLessonGuidance({lessons, drafts, save, present, onExplanation}) {
  let lesson, draft, explanationFeedback = "";
  let explained = false;
  const reason = (item, work) => work.completed ? reasoningFor(item, work) : null;

  function inheritedMode() {
    let latest = 0, mode = "quiet";
    for (const item of lessons) {
      const other = drafts.get(item.id), state = other.coaching;
      if (item === lesson || state.at <= latest) continue;
      if (hasExplanation(other, reason(item, other))) {
        latest = state.at; mode = "lead";
      } else if (!other.completed && state.depth > 0 && !state.paused) {
        latest = state.at; mode = "hint";
      }
    }
    return mode;
  }

  function render() {
    if (!lesson) return;
    const state = draft.coaching, reasoning = reason(lesson, draft);
    explained = hasExplanation(draft, reasoning);
    const mode = state.depth ? "hint" : explained || state.paused ? "lead" :
      state.at || draft.completed ? "quiet" : inheritedMode();
    let hint = state.depth === 2 ? lesson.hint : questions[lesson.id];
    if (reasoning && !explained && !reasoning.automatic) hint = state.depth === 2 ? reasoning.prompt :
      "Look at the observation you cited. Which reading would change if your interpretation were wrong?";
    present(lesson, mode);
    renderPanel({lesson, draft, mode, hint, reasoning, explained, explanationFeedback, canEscalate:state.depth < 2});
  }

  function persist() {
    draft.coaching.at = Date.now();
    save(lesson.id, draft);
    render();
  }

  function showHint() {
    const state = draft.coaching;
    const currentMode = !state.at && !draft.completed ? inheritedMode() : "quiet";
    state.depth = Math.min(2, (state.depth || (currentMode === "hint" ? 1 : 0)) + 1);
    state.paused = false;
    persist();
  }

  function retry(signature) {
    const state = draft.coaching;
    if (state.attempt === signature) { render(); return; }
    state.attempt = signature;
    if (!state.paused) state.depth = Math.min(2, state.depth + 1);
    persist();
  }

  const renderPanel = setupLessonCoach({
    onHint:showHint,
    onLead() { draft.coaching.paused = true; draft.coaching.depth = 0; persist(); },
    onExplain(index, choice) {
      const reasoning = reason(lesson, draft), row = draft.evidence[index];
      if (!reasoning || reasoning.automatic || !row) return;
      if (!reasoning.accepts(row, choice)) {
        explanationFeedback = "Check that your observation and interpretation support the same claim.";
        retry("explain:" + rowKey(row) + choice);
        return;
      }
      draft.coaching.proof = {row:rowKey(row), choice};
      draft.coaching.depth = 0;
      draft.coaching.attempt = "";
      explanationFeedback = "";
      persist();
      onExplanation();
    }
  });

  return {
    explained: () => explained,
    open(item, work) { lesson = item; draft = work; explanationFeedback = ""; render(); },
    edit() {
      explanationFeedback = "";
      if (draft.coaching.proof && !hasExplanation(draft, reason(lesson, draft))) draft.coaching.proof = null;
      render();
    },
    failed(issue) { retry(attemptKey(lesson, draft, issue)); },
    passed() {
      draft.coaching.depth = 0;
      draft.coaching.attempt = "";
      explanationFeedback = "";
      persist();
    },
    refreshIntro() {
      if (!lesson || draft.completed || draft.coaching.paused) return;
      draft.coaching = restoreCoaching(null);
      save(lesson.id, draft);
      render();
    }
  };
}
