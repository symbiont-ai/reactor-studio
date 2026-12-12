const unsure = {id:"unsure", label:"I'm not sure yet."};

export const introChecks = {
  distek: {
    firstLessonId: "trace-protein",
    questions: [
      {
        id: "reference", focus: "Using a known sample to check a test",
        prompt: "Two labs get different results. How could a reference protein help them investigate?",
        options: [
          {id:"feed", label:"Add it to the nutrient feed so the two cultures grow at the same rate."},
          {id:"compare", label:"Test the same known protein in both labs and compare each result with what is expected."},
          {id:"volume", label:"Use it to find the liquid volume in each reactor."}, unsure
        ],
        correctId: "compare",
        help: "If a test gave a surprising result on an unfamiliar sample, what could you learn by testing a familiar one?",
        step: "Before starting the run, say what you would want to know about a protein before using it to check a test."
      },
      {
        id: "product", focus: "Locating the released protein during feeding",
        prompt: "Fresh feed has started entering the glass vessel. Before harvest, which observation would tell you whether the cells have released protein?",
        options: [
          {id:"sample", label:"A protein measurement from a sample of the liquid around the cells."},
          {id:"temperature", label:"A change in the temperature shown on the controller."},
          {id:"feed-volume", label:"A drop in the liquid level of the feed bottle."}, unsure
        ],
        correctId: "sample",
        help: "Follow the feed line and the harvest line with your eyes. Where would you look for material released by a cell?",
        step: "At a point during feeding, compare the In vessel and Collected readings. Capture the observation you would use to defend your choice."
      }
    ]
  },
  cytiva: {
    firstLessonId: "flow-paths",
    questions: [
      {
        id: "return", focus: "Tracing the cell return path",
        prompt: "Imagine tagging one producer cell and following it to the external filter. Where would you expect it to go next?",
        options: [
          {id:"harvest", label:"Into the harvest bag with the collected antibody."},
          {id:"feed", label:"Into the fresh medium supply."},
          {id:"reactor", label:"Along the return line toward the reactor with most of the other cells."}, unsure
        ],
        correctId: "reactor",
        help: "Find the filter on the schematic. Which line would you watch to find out where a tagged cell goes?",
        step: "Trace each line from the filter to its destination. Predict which destination you would inspect for the tagged cell."
      },
      {
        id: "exchange", focus: "Accounting for liquid entering and leaving",
        prompt: "The harvest bag is filling while the liquid level in the reactor stays steady. How could both happen?",
        options: [
          {id:"settling", label:"Cells settle to the bottom, leaving more space in the reactor."},
          {id:"replacement", label:"Fresh medium enters the reactor as liquid leaves for the harvest bag."},
          {id:"empty", label:"The harvest bag holds antibody without any liquid."}, unsure
        ],
        correctId: "replacement",
        help: "Watch both containers over the same interval. What else would you need to track to account for their levels?",
        step: "Capture two points during collection. Compare Vessel liquid and Collected liquid across those observations and trace the inlet as well as the outlet."
      }
    ]
  }
};

const key = "intro-check-v1";

export function createIntroCheck(device, notebookPromise) {
  const {firstLessonId, questions} = introChecks[device];
  const listeners = new Set();
  let answers = null;
  let notebook;

  // When the browser refuses notebook writes, carry just these two choices to
  // the student's next history entry. The lesson URL stays shareable and clean.
  function updateHistoryCopy() {
    if (!history.state?.reactorIntro) return;
    const state = {...history.state};
    if (notebook.isTemporary(key)) state.reactorIntro = {scope:notebook.scope, answers};
    else delete state.reactorIntro;
    history.replaceState(state, "");
  }

  function validated(candidate) {
    if (!candidate || !questions.every(q => q.options.some(option => option.id === candidate[q.id]))) return null;
    return Object.fromEntries(questions.map(q => [q.id, candidate[q.id]]));
  }

  function refresh() {
    const saved = validated(notebook.read(key));
    if (questions.every(q => saved?.[q.id] === answers?.[q.id])) return;
    answers = saved;
    for (const listener of listeners) listener();
  }

  const ready = notebookPromise.then(store => {
    notebook = store;
    const carry = history.state?.reactorIntro;
    const carried = carry?.scope === store.scope && validated(carry.answers);
    if (carried) store.write(key, carried);
    refresh();
    updateHistoryCopy();
    store.onExternalChange(key, () => { refresh(); updateHistoryCopy(); });
  });

  return {
    questions, firstLessonId, ready,
    read: () => answers && {...answers},
    submit(candidate) {
      const next = validated(candidate);
      if (!notebook || !next) return false;
      answers = next;
      notebook.write(key, answers);
      updateHistoryCopy();
      for (const listener of listeners) listener();
      return true;
    },
    carryToLesson(href) {
      if (!answers || !notebook.isTemporary(key)) return false;
      history.pushState({reactorIntro:{scope:notebook.scope, answers}}, "", href);
      location.reload();
      return true;
    },
    support() {
      if (!answers) return {mode:"standard", missed:[]};
      const missed = questions.filter(q => answers[q.id] !== q.correctId);
      return {mode: ["independent", "focused", "guided"][missed.length], missed};
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
