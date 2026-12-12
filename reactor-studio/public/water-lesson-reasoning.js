// A correct number opens a chance to explain it. The observation citation
// uses the same evidence selection and tolerances as the lesson calculation.
const explanations = {
  "batch-inventory": {
    prompt: "Choose the vessel observation you used for your estimate. What makes its two readings useful together?",
    choices: [
      {id:"nominal-volume", label:"The vessel's size label tells me how many liters held protein at this point."},
      {id:"working-volume", label:"The sample tells me the units in one liter. The working volume tells me how many such liters were in the vessel then."},
      {id:"concentration", label:"The sample reading already counts all the protein in the vessel."}
    ],
    accepts(lesson, draft, row, choice) {
      return choice === "working-volume" && lesson.check({...draft, evidence:[row]}) === null;
    }
  },
  "pooled-inventory": {
    prompt: "Choose the later pool sample from your calculation. What does its concentration let you estimate?",
    choices: [
      {id:"instant-outlet", label:"The concentration of liquid passing through the filter at that instant."},
      {id:"reactor-stock", label:"The total antibody in the reactor when I multiply by the reactor volume."},
      {id:"mixed-pool", label:"The antibody already collected when I multiply the mixed-bag concentration by the bag volume at that point."}
    ],
    claim: "mixed-pool"
  },
  "close-the-collection": {
    prompt: "Choose the closed observation paired with your open capture. What did the percentage compare?",
    choices: [
      {id:"pool-share", label:"I compared the units in the harvest bag with all the units in the bag and reactor at closure."},
      {id:"bag-fill", label:"I compared the harvest bag's liquid volume with the bag's capacity."},
      {id:"remaining", label:"I compared the units remaining in the reactor with the units in both places."}
    ],
    claim: "pool-share"
  },
  "interval-concentration": {
    prompt: "Choose the observation at the end of the interval you compared. What does the calculation tell you about the incoming liquid?",
    choices: [
      {id:"instant", label:"It gives the concentration crossing the outlet exactly when I took the last sample."},
      {id:"interval-mean", label:"The changes in units and liters describe the average concentration of the liquid added between my two observations."},
      {id:"entire-bag", label:"It averages all the liquid in the bag, including the liquid already there at my first observation."}
    ],
    claim: "interval-mean"
  },
  "compare-harvests": {
    prompt: "Choose the later receiver observation from the two transfers that support your difference. What happened to the displayed collected amount?",
    choices: [
      {id:"less", label:"The later receiver held fewer units than the earlier receiver."},
      {id:"same", label:"The receivers held the same number of units at the displayed precision."},
      {id:"more", label:"The later receiver held more units than the earlier receiver."}
    ],
    accepts(lesson, draft, row, choice) {
      return lesson.comparisons(draft).some(([earlier, later]) => {
        if (row !== later) return false;
        const change = Number(later.collectedU.toFixed(1)) - Number(earlier.collectedU.toFixed(1));
        if (change > 0) return choice === "more";
        if (change < 0) return choice === "less";
        return choice === "same";
      });
    }
  }
};

export function reasoningFor(lesson, draft) {
  if ((lesson.capstone && !draft.plan?.trim()) || lesson.check(draft) !== null) return null;

  // These lessons already ask for an interpretation and grade the actual
  // captures behind it. The Cytiva capstone also verifies the student's verdict.
  if (lesson.choices || lesson.stopComparison) return {automatic:true};

  const explanation = explanations[lesson.id];
  if (!explanation) return null;
  return {
    prompt: explanation.prompt,
    choices: explanation.choices,
    accepts(row, choice) {
      if (!row || !draft.evidence.includes(row)) return false;
      if (explanation.accepts) return explanation.accepts(lesson, draft, row, choice);
      const pair = lesson.observations(draft.evidence);
      return pair?.[1] === row && explanation.claim === choice;
    }
  };
}
