// These activities use the Distek teaching run and its synthetic assay.
function vesselSample(frame, detection) {
  const sample = frame.sample;
  return !frame.harvested && sample?.site === "vessel" && sample.progress === frame.progress
    && sample.status === "available" && sample.detection === detection;
}

function recordedTransfers(evidence, requireSample = false) {
  return evidence.filter(after => after.harvested && after.collectedU > 0 && after.volumeL === 0
    && evidence.some(before => !before.harvested && before.runId === after.runId && before.progress === after.progress
      && before.vesselU > 0 && before.collectedU === 0 && (!requireSample || vesselSample(before, "detected"))));
}

function numericAnswer(answer) {
  if (typeof answer !== "number" && (typeof answer !== "string" || answer.trim() === "")) return NaN;
  return Number(answer);
}

function harvestPlanIssue({plan, predicted}) {
  if (!plan?.trim()) return "Write the question you will test with your two harvests.";
  if (!["more", "less", "same"].includes(predicted)) {
    return "Predict how the later receiver's inventory will compare with the earlier one before starting your runs.";
  }
  return null;
}

function harvestComparisonPair(evidence) {
  // Both sides of a transfer must belong to the current prediction.
  const current = evidence.filter(row => row.runId && !row.priorPlan);
  const transfers = recordedTransfers(current, true).sort((a, b) => a.progress - b.progress);
  for (const earlier of transfers) {
    const later = transfers.findLast(row => row.progress > earlier.progress && row.runId !== earlier.runId);
    if (later) return [earlier, later];
  }
  return null;
}

export const distekLessons = [
  {
    id: "trace-protein",
    title: "Trace the reference protein",
    level: "Novice",
    objective: "Locate the product while the glass vessel is receiving feed.",
    brief: "A lab wants a reference protein it can use to check a test. In this demonstration, the cells release that protein into liquid. The workbench tracks how much protein is in the glass vessel and how much has reached the receiver.",
    steps: [
      "Inspect the connections from the feed container to the glass vessel and from the vessel to the receiver. Start guided run if you would like to hear the explanation.",
      "Move the run slider into Feed and accumulate. Once Medium added is greater than zero, compare In vessel with Collected and choose Capture observation before harvesting."
    ],
    hint: "Trace the feed line and the harvest line separately. Which product counter changed?",
    question: "At your captured point, where has the reference protein accumulated?",
    choices: ["In the feed container", "In the liquid inside the glass vessel", "In the harvest receiver"],
    feedback: "Your snapshot shows medium entering the batch, a positive protein inventory in the vessel, and an empty receiver. The later transfer is a separate event.",
    check({evidence, answer}) {
      if (!evidence.some(frame => !frame.harvested && frame.feedL > 0 && frame.vesselU > 0 && frame.collectedU === 0)) {
        return "Capture a point in Feed and accumulate while the vessel still holds the batch and Medium added is above zero.";
      }
      return answer === "In the liquid inside the glass vessel" ? null : "Compare the two inventory counters in the observation you captured.";
    }
  },
  {
    id: "low-sample",
    title: "Interpret a low sample",
    level: "Novice",
    objective: "Use two samples to explain what a detection limit lets you conclude.",
    brief: "An assay tests a small sample of liquid. This simulated assay reports a concentration in units per liter (U/L) or reports that the signal falls below 0.5 U/L. Replaying the run lets you see what changes as more protein appears.",
    steps: [
      "Move to an early point in Grow the culture. Choose Take sample, then Capture observation when the assay reports Below 0.5 U/L.",
      "Move forward in the same run. Once a second vessel sample gives a numerical reading, capture that observation too. Keep the batch in the vessel for both samples."
    ],
    hint: "Try a point near the start of Grow the culture, then one later in Feed and accumulate. Read the assay message for each sample.",
    question: "Which conclusion do your two readings support?",
    choices: [
      "The first sample proves the vessel held zero protein.",
      "Both samples establish the exact moment the cells began releasing protein.",
      "The first sample was below the reporting limit. The later sample was measurable."
    ],
    feedback: "Your two samples bracket a change in detectability. The first observation leaves a range of concentrations possible, including small amounts above zero.",
    check({evidence, answer}) {
      const low = evidence.filter(frame => vesselSample(frame, "below-range"));
      if (!low.length) return "Take and capture a glass-vessel sample early enough for the assay to report Below 0.5 U/L.";
      if (!evidence.some(later => vesselSample(later, "detected")
          && low.some(early => early.runId === later.runId && early.progress < later.progress))) {
        return "Capture a later, measurable vessel sample from the same run as your below-range result.";
      }
      return answer === this.choices[2] ? null : "Read the range printed for the early sample. Which values could fit inside it?";
    }
  },
  {
    id: "batch-inventory",
    title: "Estimate the batch inventory",
    level: "Intermediate",
    objective: "Estimate total protein from a sample of a batch whose volume changes.",
    brief: "Concentration tells you how much protein is in one liter. To estimate the number of units in the batch, multiply the sample concentration by the liters actually present at that point. The 2 L device label describes the vessel size. The working volume changes during the demonstration.",
    steps: [
      "Pick a point in Feed and accumulate before harvest. Take sample and choose Capture observation. Find the measured U/L and the vessel liquid volume for that observation.",
      "Calculate the estimated batch amount using those two readings. If you captured several samples, choose one and keep its readings together."
    ],
    hint: "For the units to cancel, multiply U/L by L. Use the concentration from the sampled liquid and the vessel volume at the same time.",
    question: "What is your sample-based estimate of protein in the vessel? Enter units to one decimal place.",
    unit: "U",
    feedback: "Your estimate uses the sampled concentration and the working volume from the same observation. The independent inventory trace lets you see the effect of assay error and rounding.",
    check({evidence, answer}) {
      const samples = evidence.filter(frame => frame.feedL > 0 && vesselSample(frame, "detected"));
      if (!samples.length) return "Capture a detectable glass-vessel sample after feeding has started and before transferring the batch.";
      const value = numericAnswer(answer);
      const matches = samples.some(frame => {
        const concentration = frame.sample.readingUPerL;
        const displayedVolume = Number(frame.volumeL.toFixed(2));
        return [frame.volumeL, displayedVolume].some(volume => Math.abs(value - concentration * volume) <= 0.051);
      });
      return matches ? null : "Use the sampled U/L and the vessel liters from the same captured point. Multiply them and round to one decimal place.";
    }
  },
  {
    id: "batch-transfer",
    title: "Audit a batch transfer",
    level: "Intermediate",
    objective: "Account for the same inventory on both sides of a transfer.",
    brief: "A sharp drop on the vessel trace can have more than one explanation. The receiving container offers a second observation. Capture both sides of the transfer at the same simulated time so that product made between readings cannot affect your comparison.",
    steps: [
      "Choose a point in Feed and accumulate where the vessel holds measurable product. Capture observation and record both product counters.",
      "Without moving the slider, choose Harvest batch. Capture observation again. Follow the change in vessel liquid, collected liquid, and protein units."
    ],
    hint: "Compare the vessel's loss in units with the receiver's gain in units. The before and after captures should show the same percentage.",
    question: "Which statement accounts for the change in the two counters?",
    choices: [
      "Receiver protein increased by the amount that left the glass vessel.",
      "Product disappeared when the vessel reading fell.",
      "The receiver gained only the protein that was in the feed container."
    ],
    feedback: "Your paired captures show that transferring the batch changes where the product is counted. Adding the two inventories gives the same total on either side of the transfer.",
    check({evidence, answer}) {
      if (!recordedTransfers(evidence).length) {
        return "Capture the filled vessel, choose Harvest batch without changing the time, then capture the receiver at that same percentage in the same run.";
      }
      return answer === this.choices[0] ? null : "Use the units in both containers to account for the step in the plot.";
    }
  },
  {
    id: "level-proxy",
    title: "Test a liquid-level proxy",
    level: "Advanced",
    objective: "Test the claim that a level sensor alone can indicate how much protein a batch contains.",
    brief: "Imagine mounting a camera outside this glass vessel. A colleague proposes estimating protein inventory from liquid level alone. In a fixed vessel, two observations at the same liquid volume are a useful test of that proposal.",
    steps: [
      "Scrub through one unharvested batch. Find a stretch where Vessel liquid stays steady while In vessel changes.",
      "Choose two separated points in that stretch. Take a glass-vessel sample and capture an observation at each point. Look for two measurable concentrations that differ by at least 1 U/L.",
      "Compare the volume, assay and inventory at the two points. Decide what evidence a camera measuring level alone would miss."
    ],
    hint: "Watch Medium added as you approach the end of the run. Once the feed counter stops moving, what keeps changing?",
    question: "What does your pair of observations say about an estimate based only on liquid level?",
    choices: [
      "A single level uniquely determines protein inventory throughout this batch.",
      "The same liquid level can accompany different protein inventories.",
      "A steady level means the assay reading must stay constant."
    ],
    feedback: "At the same working volume, your two samples and the product inventory changed. A level sensor can track liquid height, but a second measurement is needed to distinguish these two states.",
    extension: "If your camera had perfect height accuracy, which uncertainty in its protein estimate would still remain? Name one independent reading you could use to test it.",
    check({evidence, answer}) {
      const measured = evidence.filter(frame => vesselSample(frame, "detected"));
      const pair = measured.some(first => measured.some(second => first.runId === second.runId
        && first.progress < second.progress && Math.abs(first.volumeL - second.volumeL) < 0.000001
        && Math.abs(first.vesselU - second.vesselU) >= 1
        && Math.abs(first.sample.readingUPerL - second.sample.readingUPerL) >= 1));
      if (!pair) return "Capture two detectable vessel samples in one run, at the same working volume and at least 1 U/L apart. Watch when the feed stops.";
      return answer === this.choices[1] ? null : "Would the camera be able to distinguish the two liquid levels in your captured evidence?";
    }
  },
  {
    id: "compare-harvests",
    title: "Defend a harvest comparison",
    level: "Advanced",
    capstone: true,
    harvestComparison: true,
    planIssue: harvestPlanIssue,
    pair: harvestComparisonPair,
    objective: "Plan a two-run experiment and defend a claim about its result.",
    brief: "Your team wants to know how the chosen transfer point changes the amount of reference protein in the receiver. You choose the two stopping points. The replay repeats the same synthetic batch until you intervene, which lets you isolate the effect of that decision.",
    steps: [
      "Write a question about two harvest points. Before starting either run, predict whether the later receiver will hold more, fewer or the same number of units.",
      "In your first run, take a measurable vessel sample and capture it. At that same point, choose Harvest batch and capture the receiver.",
      "Choose Restart. Repeat the sample, capture, harvest and capture sequence at a different point in the new run. For a manual comparison, choose two points before the end of the timeline.",
      "Cite the two receiver amounts and calculate their absolute difference. Compare the measured direction with your prediction. If you recorded extra transfers, use the earliest and latest qualifying stops from separate runs."
    ],
    hint: "Read Collected in each closed receiver observation. Which reading was larger, or were they equal at the displayed precision? Compare that pattern with your prediction.",
    question: "By how many product units did your two receiver inventories differ? Enter the absolute difference to one decimal place.",
    unit: "U",
    feedback: "Your cited receiver amounts, their difference and your verdict agree with the two recorded transfers and your original prediction.",
    extension: "What extra evidence would you need before using this difference to make a claim about a physical reactor? State a measurement and what outcome would change your mind.",
    check(draft) {
      const planIssue = harvestPlanIssue(draft);
      if (planIssue) return planIssue;
      const pair = harvestComparisonPair(draft.evidence);
      if (!pair) return "Use two separate runs and different stop points. Each needs a captured, detectable vessel sample and a receiver capture immediately after harvest at the same percentage.";

      // The student can see tenths of a unit. Use those same readings for both
      // the difference and direction, including a tie after rounding.
      const [early, late] = pair.map(row => Number(row.collectedU.toFixed(1)));
      if (numericAnswer(draft.earlyU) !== early) {
        return "Cite the Collected amount in U from the earlier stop's closed receiver observation.";
      }
      if (numericAnswer(draft.lateU) !== late) {
        return "Cite the Collected amount in U from the later stop's closed receiver observation.";
      }
      if (numericAnswer(draft.answer) !== Number(Math.abs(late - early).toFixed(1))) {
        return "Subtract the smaller displayed receiver amount from the larger. Enter the difference to one decimal place.";
      }
      const observed = late > early ? "more" : late < early ? "less" : "same";
      if (draft.observed !== observed) {
        return "Compare the two cited amounts. How did the later receiver's inventory compare with the earlier one?";
      }
      const verdict = draft.predicted === observed ? "supports" : "contradicts";
      if (draft.verdict !== verdict) {
        return "Compare the measured direction with your original prediction. Decide whether they agree.";
      }
      return null;
    }
  }
];
