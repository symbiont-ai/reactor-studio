// These timelines illustrate material balances. Progress is a teaching clock,
// and U is an arbitrary amount of product. The curves are synthetic.
export const DEVICE_IDS = Object.freeze(["distek", "cytiva"]);

const phaseText = {
  distek: [
    ["Charge the glass vessel", "The glass vessel holds culture medium and Chinese hamster ovary (CHO) cells that make a reference protein."],
    ["Grow the culture", "Cell activity increases. The cells begin releasing protein into the liquid."],
    ["Feed and accumulate", "Fresh medium enters over time. Protein stays in the vessel until the operator collects the batch."],
    ["Collect the batch", "The vessel contents have moved into the harvest receiver. This crude harvest goes on to clarification and purification."]
  ],
  cytiva: [
    ["Charge the single-use bag", "The bag holds culture medium and CHO cells that make a model monoclonal antibody. The collection bag starts empty."],
    ["Establish the culture", "Cell activity increases and antibody accumulates inside the reactor bag."],
    ["Exchange and collect", "Fresh medium enters as a filter retains most cells. Antibody-bearing liquid leaves at the same volume rate and accumulates in the collection bag."],
    ["Close the collection", "Collection has stopped. The harvest pool can be sampled for downstream processing. Product still in the reactor bag is accounted for separately."]
  ]
};

function requireDevice(device) {
  if (!DEVICE_IDS.includes(device)) throw new RangeError("Choose distek or cytiva.");
}

function requireProgress(value, minimum, name) {
  if (!Number.isInteger(value) || value < minimum || value > 100) {
    throw new RangeError(`${name} must be an integer between ${minimum} and 100.`);
  }
}

function smoothRise(progress, start, end) {
  const fraction = Math.max(0, Math.min(1, (progress - start) / (end - start)));
  return fraction * fraction * (3 - 2 * fraction);
}

function activity(progress, perfusion) {
  // Dimensionless relative signal from an illustrative culture. This is independent
  // of the product assay, so a high activity reading alone cannot identify a harvest.
  const adaptation = 10 + 83 * smoothRise(progress, 4, 56);
  return adaptation - (perfusion ? 5 : 38) * smoothRise(progress, 65, 100);
}

export function simulateDemo(device, { harvestAt = 100 } = {}) {
  requireDevice(device);
  requireProgress(harvestAt, 1, "Harvest point");
  const perfusion = device === "cytiva";
  const initialVolume = perfusion ? 7 : 1.2;
  const cellRetentionFraction = 0.995;
  let cellActivityLoss = 0;
  let volumeL = initialVolume;
  let vesselU = 0;
  let collectedU = 0;
  let producedU = 0;
  let collectedL = 0;
  let feedL = 0;
  const frames = [];
  for (let progress = 0; progress <= 100; progress++) {
    const batchProgress = Math.min(progress, harvestAt);
    const incomingActivity = Math.max(0, activity(batchProgress, perfusion) - cellActivityLoss);
    if (progress > 0 && progress <= harvestAt) {
      // Production is a smooth illustrative source term proportional to the activity
      // signal and liquid volume. Incoming medium carries zero product.
      const synthesized = (incomingActivity / 100) * volumeL * smoothRise(progress, 6, 32);
      vesselU += synthesized;
      producedU += synthesized;
      if (progress >= 34 && perfusion) {
        const exchangedL = 0.12;
        const outletTiter = 0.92 * vesselU / volumeL;
        const transferredU = outletTiter * exchangedL;
        collectedU += transferredU;
        vesselU -= transferredU;
        collectedL += exchangedL;
        feedL += exchangedL;
        cellActivityLoss += incomingActivity * (exchangedL / volumeL) * (1 - cellRetentionFraction);
        // Equal inflow and outflow keep the working volume constant. Only the
        // transferred product leaves. Both sides of the filter retain an inventory.
      } else if (progress >= 34) {
        const addedL = progress <= 82 ? 0.012 : 0;
        volumeL += addedL;
        feedL += addedL;
      }
      if (progress === harvestAt && !perfusion) {
        collectedL = volumeL;
        collectedU = vesselU;
        volumeL = 0;
        vesselU = 0;
      }
    }

    const harvested = progress >= harvestAt;
    let phase = 0;
    if (harvested) phase = 3;
    else if (progress >= 34) phase = 2;
    else if (progress >= 8) phase = 1;
    const [title, stageDescription] = phaseText[device][phase];
    const description = perfusion && harvested && collectedL === 0
      ? "The run ended before perfusion began. The collection bag is empty."
      : stageDescription;
    frames.push({
      device, progress, batchProgress, phase, title, description, harvested,
      volumeL, feedL, collectedL, producedU, vesselU, collectedU,
      titerUPerL: volumeL > 0 ? vesselU / volumeL : null,
      poolTiterUPerL: collectedL > 0 ? collectedU / collectedL : null,
      activityPct: harvested && !perfusion ? 0 : Math.max(0, activity(batchProgress, perfusion) - cellActivityLoss),
      // Illustrative fraction of cells rejected by the retention unit, not the
      // fraction of soluble antibody passing through. No cell assay is modeled.
      retentionPct: perfusion && batchProgress >= 34 ? 100 * cellRetentionFraction : null
    });
  }
  return frames;
}

export function sampleDemo(device, frames, progress) {
  requireDevice(device);
  requireProgress(progress, 0, "Sample point");
  const frame = frames?.[progress];
  if (frame?.device !== device || frame.progress !== progress) {
    throw new Error("The sample must come from the displayed run and frame.");
  }
  const inPool = device === "cytiva" || frame.harvested;
  const site = inPool ? "pool" : "vessel";
  const label = inPool ? "Harvest pool" : "Glass vessel";
  const titer = inPool ? frame.poolTiterUPerL : frame.titerUPerL;
  const origin = { progress, site, label };
  if (titer === null) {
    return { ...origin, assayUPerL: null, readingUPerL: null, status: "unavailable",
      detection: "unavailable", message: "The collection bag is empty. There is no liquid here to sample." };
  }
  // Virtual, negligible-volume aliquot. Small deterministic observation error and
  // finite resolution make this a distinct instrument downstream of the mass balance.
  const deviation = 0.017 * Math.sin(1.3 * frame.batchProgress + (inPool ? 1 : 3));
  const reading = Math.round(Math.max(0, titer * (1 + deviation)) * 10) / 10;
  const detected = reading >= 0.5;
  return {
    ...origin, assayUPerL: reading, readingUPerL: reading, status: "available",
    detection: detected ? "detected" : "below-range",
    message: detected
      ? "The sample contains measurable product. This concentration can support a collection decision. Purity and potency require separate tests."
      : "The signal is below the demonstration assay's detection limit of 0.5 U/L."
  };
}
