// Assess the student's saved observations. The percentages mark positions in
// the synthetic teaching run, not elapsed time on a physical XDR-10.
function collecting(record) {
  return !record.harvested && record.collectedL > 0;
}

function poolSample(record) {
  const sample = record.sample;
  return sample?.site === "pool" && sample.progress === record.progress &&
    sample.status === "available" && Number.isFinite(sample.readingUPerL);
}

// Choose the earliest and latest qualifying progress points, even if the
// learner captured extra observations or scrubbed the timeline backwards.
function findPair(records, qualifies) {
  const sorted = [...records].sort((a, b) => a.progress - b.progress);
  for (const later of [...sorted].reverse()) {
    const earlier = sorted.find(row => row.progress < later.progress && qualifies(row, later));
    if (earlier) return [earlier, later];
  }
  return null;
}

function sampledInterval(evidence, minimumAddedL) {
  return findPair(evidence.filter(row => collecting(row) && poolSample(row)),
    (a, b) => a.runId === b.runId && (minimumAddedL === undefined || b.collectedL - a.collectedL >= minimumAddedL));
}

function latestClosure(evidence) {
  const stops = evidence.filter(row => row.harvested && row.collectedU > 0 && row.vesselU > 0)
    .sort((a, b) => b.progress - a.progress);
  for (const stop of stops) {
    const open = evidence.find(row => collecting(row) && row.runId === stop.runId && row.progress === stop.progress);
    if (open) return [open, stop];
  }
  return null;
}

function within(answer, expected, tolerance) {
  const text = String(answer ?? "").trim();
  return text !== "" && Number.isFinite(Number(text)) && Math.abs(Number(text) - expected) <= tolerance;
}

// The two citations, criterion and difference use the precision in Saved observations.
function units(value) {
  const text = String(value ?? "").trim();
  if (!/^(?:\d+(?:\.\d?)?|\.\d)$/.test(text)) return NaN;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function stopPlanIssue({plan, target, predicted}) {
  if (!String(plan ?? "").trim()) return "Write the question you will test with your two stops.";
  if (!(units(target) > 0)) return "Set a positive collection target in U, using at most one decimal place.";
  if (!["neither", "early", "late", "both"].includes(predicted)) {
    return "Predict which of the two stops will reach your target before you capture the runs.";
  }
  return null;
}

function sampledStops(evidence) {
  const closed = evidence.filter(row =>
    row.priorPlan !== true && row.harvested && row.collectedL > 0 && row.runId && poolSample(row));
  return findPair(closed, (a, b) => a.runId !== b.runId);
}

function observedOutcome(earlyMet, lateMet) {
  if (earlyMet && lateMet) return "both";
  if (earlyMet) return "early";
  return lateMet ? "late" : "neither";
}

const flowChoices = [
  "The whole reactor contents move to the pool each time the level stays steady.",
  "Most cells return to the reactor. Liquid carrying antibody enters the harvest pool.",
  "The cells enter the harvest pool while the antibody returns to the reactor."
];
const sampleChoices = [
  "The first observation establishes that antibody concentration in the reactor was zero.",
  "The later result measures the concentration of the last drop leaving the filter.",
  "The empty bag provided no specimen. The later result describes the liquid collected in the bag."
];

export const cytivaLessons = [
  {
    id: "flow-paths", level: "Novice", title: "Trace the two flow paths",
    objective: "Explain how the harvest bag can fill while the reactor level stays steady.",
    brief: "In this perfusion model, fresh liquid enters the reactor while a filter separates a cell-rich return stream from liquid going to the harvest bag. Follow the lines on the schematic, then use the volume readings to check your interpretation.",
    steps: [
      "Use Play run or the Run progress slider to reach Exchange and collect. Look at the filter, its return line, Vessel liquid and Collected liquid.",
      "Choose Capture observation during collection, then move farther along the same run and capture another observation before stopping. Compare both volumes."
    ],
    hint: "Watch the destination of the return line. A steady liquid level can hide a flow through a vessel.",
    question: "Which description fits the equipment and your two observations?",
    choices: flowChoices,
    feedback: "The return line carries most cells back. Replacement medium balances liquid sent into the harvest pool, so that pool grows while the reactor volume stays steady.",
    check({evidence, answer}) {
      const pair = findPair(evidence.filter(collecting), (a, b) =>
        a.runId === b.runId && b.collectedL > a.collectedL && Math.abs(b.volumeL - a.volumeL) < 0.01);
      if (!pair) return "Capture two different points during active collection in the same run. Look for a growing harvest volume and compare the reactor level.";
      return answer === flowChoices[1] ? null : "Trace the stream leaving the filter in each direction. Which destination receives the cells that the filter holds back?";
    }
  },
  {
    id: "first-harvest-sample", level: "Novice", title: "Get a readable harvest sample",
    objective: "Distinguish an empty collection bag from a measured concentration.",
    brief: "The sample button draws from the harvest bag. An empty bag can have a volume reading even though there is no liquid to test. Once collection starts, the sample represents everything mixed in that bag so far.",
    steps: [
      "Before any liquid has collected, choose Sample harvest in Operator decision. Capture that observation, including the message from the sampler.",
      "Move into Exchange and collect in the same run. Choose Sample harvest and capture the new observation. Find the sample location and the units of its reading."
    ],
    hint: "Look for a number with U/L beside it. What physical material did the sampler have access to the first time?",
    question: "What can you conclude from these two sampling attempts?",
    choices: sampleChoices,
    feedback: "The first attempt establishes that the receiver was empty. The second establishes a measured concentration for the pooled harvest.",
    check({evidence, answer}) {
      const empty = evidence.filter(row => !row.harvested && row.collectedL === 0 &&
        row.sample?.site === "pool" && row.sample.progress === row.progress && row.sample.status === "unavailable");
      if (!empty.length) return "Try Sample harvest while the bag is still empty and capture the response at that point.";
      const filled = evidence.some(row => collecting(row) && poolSample(row) &&
        empty.some(initial => initial.runId === row.runId && initial.progress < row.progress));
      if (!filled) return "During collection in that same run, take a harvest sample and capture it at the sampling point.";
      return answer === sampleChoices[2] ? null : "Check where the later sample came from. What did the first attempt actually measure?";
    }
  },
  {
    id: "pooled-inventory", level: "Intermediate", title: "Estimate the pooled inventory",
    objective: "Estimate the amount of antibody in the harvest bag from a sample and its matching volume.",
    brief: "A concentration describes an amount per liter. The sample comes from the mixed harvest bag, whose volume increases during collection. Pair each concentration with the bag volume at that same moment.",
    steps: [
      "Take and capture a harvest sample at two different points during collection in one run. Check how both the concentration and the pool volume changed.",
      "For the later observation, estimate the total antibody in the harvest bag. Use your measured concentration and Collected liquid. Round your estimate to one decimal place."
    ],
    hint: "Multiply the sample reading in U/L by the liters in the sampled bag. The resulting unit is U.",
    question: "How many units of antibody do you estimate were in the pool at your later sample?",
    unit: "U",
    feedback: "Your estimate uses the measured concentration and the volume of the same pool. The inventory chart uses the underlying simulation values, so a slightly different total is expected.",
    observations: sampledInterval,
    check({evidence, answer}) {
      const pair = this.observations(evidence);
      if (!pair) return "Take and capture two harvest samples at different points in the same collecting run.";
      const later = pair[1];
      if (!within(answer, later.sample.readingUPerL * later.collectedL, 0.06)) {
        return "Use the later sample's own U/L reading and pool volume. Check the units and round only the final estimate.";
      }
      return null;
    }
  },
  {
    id: "close-the-collection", level: "Intermediate", title: "Account for antibody at closure",
    objective: "Report what fraction of the modeled antibody is in the harvest bag when collection closes.",
    brief: "The inventory chart tracks antibody in two places, the reactor and the harvest pool. Closing the collection freezes both inventories. An accounting check adds the two amounts before calculating the portion in the pool.",
    steps: [
      "At a point during collection, capture the two inventory readings before closing. Stay at that progress point and choose Stop collection.",
      "Capture the closed state. Compare the amounts before and after closing, and identify the pool's share of the total at closure."
    ],
    hint: "Use Collected divided by the sum of In vessel and Collected, then express the result as a percentage.",
    question: "At that stop, what percentage of the combined antibody inventory was in the harvest pool? Round to one decimal place.",
    unit: "%",
    feedback: "Closing the collection ends the transfer. The two positive inventories show how much antibody was recovered in the pool and how much remained in the reactor.",
    observations: latestClosure,
    check({evidence, answer}) {
      const pair = this.observations(evidence);
      if (!pair) return "Capture the two inventories during collection, then stop at that same point and capture the closed state.";
      const closed = pair[1];
      if (!within(answer, 100 * closed.collectedU / (closed.collectedU + closed.vesselU), 0.2)) {
        return "Check which amount went into the numerator and whether the denominator includes both locations. Enter a percentage.";
      }
      return null;
    }
  },
  {
    id: "interval-concentration", level: "Advanced", title: "Audit an outlet concentration claim",
    objective: "Use two inventories to estimate the mean concentration of liquid entering the pool over an interval.",
    brief: "An operator points at the mixed harvest sample and says, “This is the outlet concentration right now.” You have a pool sampler and two cumulative inventory readouts. Their changes let you estimate the concentration of the liquid added over a chosen interval.",
    steps: [
      "Choose two points during collection in one run, far enough apart for at least 1 L more to enter the pool. For example, try 45% and 65%. At each point, sample the harvest and capture the observation.",
      "Use the changes in Collected antibody and Collected liquid to estimate the average concentration of the incoming liquid over that interval.",
      "Compare that result with the later pooled sample. Consider what further measurement could test the operator's claim about a single instant."
    ],
    hint: "Subtract the earlier cumulative units from the later cumulative units. Do the same for pooled liters. Divide those two changes.",
    question: "What was the average concentration of liquid added between your earliest and latest qualifying samples? Round to one decimal place.",
    unit: "U/L",
    feedback: "Inventory change divided by volume change reconstructs an interval average. The pooled sample includes earlier liquid too. An instantaneous outlet value would require a time-specific measurement at the outlet.",
    observations: evidence => sampledInterval(evidence, 1),
    check({evidence, answer}) {
      const pair = this.observations(evidence);
      if (!pair) return "Capture two actual pool samples in the same collecting run with at least 1 L added between them.";
      const [first, last] = pair;
      const mean = (last.collectedU - first.collectedU) / (last.collectedL - first.collectedL);
      // Each displayed cumulative inventory was independently rounded to 0.1 U.
      return within(answer, mean, 0.05 + 0.1 / (last.collectedL - first.collectedL) + 0.001)
        ? null : "Consider just the antibody and liquid added between the two observations. Recheck both differences before dividing.";
    },
    extension: "Could two different outlet concentration histories produce the same interval average? Sketch a pair and propose one measurement that could distinguish them."
  },
  {
    id: "stopping-rule", level: "Advanced", title: "Test a collection stopping rule", capstone: true,
    stopComparison: true, pair: sampledStops, planIssue: stopPlanIssue,
    objective: "Design a paired comparison of two stop decisions and defend a choice with measured evidence.",
    brief: "Choose how many simulated units you want in the harvest pool. Run the same model twice and vary the stop point. A prediction that the measurements contradict can earn full credit when your explanation accounts for both results.",
    steps: [
      "Before starting the first run, write your question, set a target in collected U, and predict which stops will reach it. A result equal to the target counts as reaching it.",
      "Pick a point when liquid has collected and choose Stop collection. Sample the closed pool and capture the outcome. Use Restart, then repeat at a different stop point in a new run.",
      "Cite the Collected inventory for each sampled stop and calculate the difference. Choose a tested stop that reaches your target. If both reach it, either choice is valid. If neither reaches it, choose the closest.",
      "Build your explanation by identifying which measured results reached the target and deciding whether that outcome supports or contradicts your original prediction."
    ],
    hint: "Earlier and later refer to run progress. Read the U value in each Collected entry, compare each value with the same target, then revisit what you predicted.",
    question: "Using the two displayed Collected readings, how many additional units were in the pool at the later stop? Give the difference to one decimal place.",
    unit: "U",
    feedback: "Your stop choice follows your stated target. Your two measured inventories explain how the outcome compares with your original prediction.",
    check(draft) {
      const planIssue = stopPlanIssue(draft);
      if (planIssue) return planIssue;
      const pair = sampledStops(draft.evidence);
      if (!pair) return "Stop, sample and capture the pooled harvest in each of two distinct runs. Use Restart between runs and choose different stop points.";
      const [early, late] = pair.map(row => Number(row.collectedU.toFixed(1)));
      if (units(draft.earlyU) !== early) {
        return "Check the Collected entry for the earlier sampled stop. Cite its amount in U to the displayed precision.";
      }
      if (units(draft.lateU) !== late) {
        return "Check the Collected entry for the later sampled stop. Cite its amount in U to the displayed precision.";
      }
      if (units(draft.answer) !== Number((late - early).toFixed(1))) {
        return "Compare the two displayed Collected inventories in U. Subtract the earlier stop's inventory from the later one.";
      }
      if (!["early", "late"].includes(draft.stop)) return "Choose one of the two sampled stops for your collection decision.";
      const target = units(draft.target);
      const chosen = draft.stop === "early" ? early : late;
      // When both miss the target, the larger amount is closest. A tie permits either.
      if (chosen < Math.min(target, Math.max(early, late))) {
        return "Check your chosen stop against your target and the other run. If both fall short, choose the closer stop.";
      }
      const observed = observedOutcome(early >= target, late >= target);
      if (draft.observed !== observed) {
        return "Explain which stops reached the target by comparing each cited amount with your original target.";
      }
      const verdict = draft.predicted === observed ? "supports" : "contradicts";
      if (draft.verdict !== verdict) {
        return "Compare the observed pattern with the prediction you recorded before capturing evidence. Decide whether they agree.";
      }
      return null;
    },
    extension: "Suppose a future display kept only the reactor level. Which of your two outcomes could it distinguish? Propose one additional reading that would help."
  }
];
