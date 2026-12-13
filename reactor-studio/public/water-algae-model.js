// Synthetic teaching model. These coefficients describe the virtual panel only.
export const HOURS = 12;
export const BUDGET = 60; // Wh
const LAMP_WATTS = 10;
const INITIAL_BIOMASS = 0.4; // g/L
const FULL_LIGHT = {upper: 90, middle: 100, lower: 80};

// The teaching calibration transmits 60% through a 40 mm panel at 0.4 g/L.
// This deliberately gives the same outgoing light for two different trials:
// dimming to 60% or doubling the amount of material in the optical path.
const ATTENUATION = -Math.log(0.6) / (40 * INITIAL_BIOMASS);

function checkRange(value, min, max, name) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}.`);
  }
}

function checkStep(value, step, name) {
  const steps = value / step;
  if (Math.abs(steps - Math.round(steps)) > 1e-8) {
    throw new RangeError(`${name} must use steps of ${step}.`);
  }
}

export function measure({depth, position, dual, led, biomass}) {
  checkRange(depth, 20, 60, "Panel depth");
  checkRange(led, 0, 100, "LED output");
  if (!Number.isFinite(biomass) || biomass < 0) throw new RangeError("Invalid sample mass concentration.");
  if (!Object.hasOwn(FULL_LIGHT, position)) throw new RangeError("Unknown detector position.");
  if (typeof dual !== "boolean") throw new TypeError("Choose a single or paired detector.");

  // Relative light units. The incident and transmitted detectors are at the
  // same height. A single detector only knows its full-power calibration.
  const full = FULL_LIGHT[position];
  const incident = full * led / 100;
  const transmitted = incident * Math.exp(-ATTENUATION * depth * biomass);
  const incoming = dual ? incident : full;
  const estimate = transmitted < 0.5
    ? null
    : Math.log(incoming / transmitted) / (ATTENUATION * depth);
  // A separate virtual dry-mass sample is read to the nearest 0.01 g/L.
  return {
    incident,
    transmitted: Number(transmitted.toFixed(3)),
    estimate: estimate === null ? null : Number(estimate.toFixed(3)),
    reference: Number(biomass.toFixed(2))
  };
}

function growthOverInterval(biomass, depth, led, hoursLit) {
  // Integrate exponential attenuation across the depth. The whole-panel
  // response uses average light, independently of where the student looks.
  const opticalDepth = ATTENUATION * depth * biomass;
  const meanLight = led * -Math.expm1(-opticalDepth) / opticalDepth;
  const response = meanLight / (meanLight + 28);
  return biomass * 0.14 * response * hoursLit;
}

export function simulateLighting(design, {threshold, low, high}) {
  checkRange(threshold, 0.2, 1.2, "Switch threshold");
  checkStep(threshold, 0.05, "Switch threshold");
  checkRange(low, 10, 100, "Low setting");
  checkRange(high, low, 100, "High setting");
  checkStep(low, 5, "Low setting");
  checkStep(high, 5, "High setting");

  let biomass = INITIAL_BIOMASS;
  let energy = 0;
  let cutoffHour = null;
  let led = low;
  const frames = [];
  for (let hour = 0; hour <= HOURS; hour++) {
    // Each command holds for the upcoming interval. The final sample records
    // the last setting before shutdown, with no thirteenth energy charge.
    if (cutoffHour !== null) led = 0;
    else if (hour > 0 && hour < HOURS) {
      const previous = frames.at(-1).estimate;
      led = previous !== null && previous >= threshold ? high : low;
    }
    const sample = measure({...design, led, biomass});
    frames.push({hour, led, biomass, energy, ...sample});
    if (hour === HOURS || led === 0) continue;

    const watts = LAMP_WATTS * led / 100;
    const hoursLit = Math.min(1, (BUDGET - energy) / watts);
    biomass += growthOverInterval(biomass, design.depth, led, hoursLit);
    energy = Math.min(BUDGET, energy + watts);
    if (energy === BUDGET && hour + hoursLit < HOURS) cutoffHour = hour + hoursLit;
  }
  return {frames, energy, finalBiomass: biomass, gain: biomass - INITIAL_BIOMASS, cutoffHour};
}
