/* Reproducible teaching models. The only fluid dynamics model is water in a teaching vessel. */
(() => {
  "use strict";

  const SAMPLE_COUNT = 24;
  const MIDPOINT = SAMPLE_COUNT / 2;
  const WIDTH = 160;
  const HEIGHT = 120;
  const TRACKS = ["instruments", "controls", "actuators", "application"];
  const SCENARIOS = ["baseline", "challenge", "transfer"];
  const UNITS = { instruments: "mm", controls: "mm", actuators: "%", application: "pts" };
  const TOLERANCES = { instruments: 3, controls: 5, actuators: 6, application: 8 };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const round = value => Math.round(value * 100) / 100;
  const choice = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
  function number(value, fallback, min, max) {
    if (value == null || value === "" || !Number.isFinite(Number(value))) return fallback;
    return clamp(Number(value), min, max);
  }

  function resolveConfig(source = {}) {
    const input = source || {};
    return {
      track: choice(input.track, TRACKS, "instruments"),
      scenario: choice(input.scenario, SCENARIOS, "baseline"),
      mount: choice(input.mount, ["low", "mid", "high"], "mid"),
      strip: choice(input.strip, ["left", "center"], "left"),
      light: choice(input.light, ["diffuse", "glare"], "diffuse"),
      level: number(input.level, 55, 0, 100),
      gain: number(input.gain, 50, 0, 100),
      threshold: number(input.threshold, 65, 0, 100),
      proxy: choice(input.proxy, ["appearance", "compression"], "appearance")
    };
  }

  function resolveSeed(value) {
    return Math.trunc(number(value, 1, 0, 2147483647));
  }

  // Indexable noise lets any saved sample be replayed without a mutable generator.
  function noise(seed, index) {
    let n = Math.imul(seed + 17, 1103515245) ^ Math.imul(index + 23, 134775813);
    n ^= n >>> 16;
    n = Math.imul(n, 2246822507);
    return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
  }

  function condition(config, seed) {
    if (config.scenario === "baseline") return "baseline";
    const transferChange = config.scenario === "transfer" && seed % 2 === 1;
    switch (config.track) {
      case "instruments": return transferChange ? "actual-level-change" : "side-glare";
      case "controls": return transferChange ? "target-step" : "outflow-disturbance";
      case "actuators": return transferChange ? "command-step" : "restricted-travel";
      case "application": return transferChange ? "different-sample-set" : "appearance-shift";
    }
  }

  function referenceHeight(config, seed, index, event) {
    // Two reference water marks cover 0–100 mm. Test fills vary slightly by case.
    const fill = clamp(config.level + (seed === 1 ? 0 : Math.round((noise(seed, 0) - .5) * 12)), 0, 100);
    if (event !== "actual-level-change" || index < MIDPOINT) return fill;
    const target = fill > 35 ? fill - 19 : fill + 19;
    return round(fill + (target - fill) * Math.min(1, (index - MIDPOINT + 1) / 4));
  }

  function cameraRow(height, mount) {
    const angle = mount === "low" ? -1 : mount === "high" ? 1 : 0;
    const fraction = height / 100;
    return 110 - fraction * 100 + angle * (2 + 11 * fraction * (1 - fraction));
  }

  // Formation of the image and measurement from its pixels are intentionally separate.
  function capture(height, config, seed, index, event, calibration = false) {
    const pixels = new Uint8Array(WIDTH * HEIGHT);
    const line = cameraRow(height, config.mount);
    const glint = !calibration && (config.light === "glare" || (event === "side-glare" && index >= MIDPOINT));
    const bandY = Math.round(27 + 8 * noise(seed, 31));
    const bandOffset = config.mount === "high" ? 6 : (config.mount === "low" ? -5 : 0);
    for (let x = 0; x < WIDTH; x++) {
      const inside = x >= 24 && x <= 135;
      const curve = Math.round(1.6 * Math.pow((x - 80) / 57, 2));
      const glassShade = Math.round(12 * Math.cos((x - 76) / 28));
      for (let y = 0; y < HEIGHT; y++) {
        let tone = 43 + Math.floor(y / 18);
        if (inside && y >= 4 && y <= 115) {
          tone = (y < Math.round(line) - curve ? 183 : 116) + glassShade;
          if (x < 28 || x > 131) tone -= 35;
          if (x > 30 && x < 34) tone += 20;
          if (glint && x >= 39 + bandOffset && x <= 62 + bandOffset && y >= bandY && y <= bandY + 4) tone += 96;
        }
        const grain = ((x * 3 + y * 5 + (seed % 13) + index * 3) % 7) - 3;
        pixels[y * WIDTH + x] = clamp(tone + grain, 0, 255);
      }
    }
    return pixels;
  }

  const stripColumn = strip => strip === "left" ? 52 : 82;
  function detect(pixels, strip) {
    const center = stripColumn(strip);
    let best = -Infinity;
    let detected = 0;
    for (let y = 6; y <= 112; y++) {
      let difference = 0;
      for (let x = center - 4; x <= center + 4; x++) {
        difference += pixels[(y - 1) * WIDTH + x] - pixels[y * WIDTH + x];
      }
      if (difference > best) {
        best = difference;
        detected = y;
      }
    }
    return detected;
  }

  function calibrationFor(config, seed) {
    const rowAt = height => detect(capture(height, config, seed, 0, "baseline", true), config.strip);
    return { lowMark: 20, lowRow: rowAt(20), highMark: 80, highRow: rowAt(80) };
  }

  function estimateFromRow(row, calibration) {
    const { lowMark, lowRow, highMark, highRow } = calibration;
    return round(lowMark + (row - lowRow) * (highMark - lowMark) / (highRow - lowRow));
  }

  function sampleCamera(config, seed, i, event, calibration) {
    const reference = referenceHeight(config, seed, i, event);
    const pixels = capture(reference, config, seed, i, event);
    const row = detect(pixels, config.strip);
    return { pixels, row, reference, measured: estimateFromRow(row, calibration) };
  }

  function record(t, reference, measured) {
    return { t, reference: round(reference), measured: round(measured) };
  }

  function controlTrace(config, seed, event) {
    const trace = [];
    const baseTarget = config.level;
    let actual = clamp(baseTarget + (baseTarget < 15 ? 9 : -9), 0, 100);
    let flow = 0;
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const disturbed = i >= MIDPOINT;
      const target = event === "target-step" && disturbed ? clamp(baseTarget + (baseTarget > 72 ? -16 : 16), 0, 100) : baseTarget;
      const drain = event === "outflow-disturbance" && disturbed ? 2.5 + noise(seed, 7) : 0;
      const demand = clamp((target - actual) * config.gain / 100, -18, 18);
      flow += .33 * (demand - flow);
      actual = clamp(actual + flow - drain, 0, 100);
      trace.push(record(i, target, actual));
    }
    return trace;
  }

  function actuatorTrace(config, seed, event) {
    const trace = [];
    let position = 0;
    const stopAt = 30 + Math.round(noise(seed, 2) * 12);
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const second = i >= MIDPOINT;
      const command = event === "command-step" && second
        ? clamp(config.threshold + (config.threshold > 60 ? -26 : 26), 0, 100) : config.threshold;
      const requested = event === "restricted-travel" && second ? Math.min(command, stopAt) : command;
      position += (requested - position) * (.06 + .75 * config.gain / 100);
      trace.push(record(i, command, position));
    }
    return trace;
  }

  // This is a synthetic product-observation dataset, with no production or growth model.
  function applicationTrace(config, seed, event) {
    const trace = [];
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const shifted = i >= MIDPOINT;
      const reference = clamp(52 + 16 * Math.sin(i * .42) + 5 * noise(seed, i)
        + (event === "different-sample-set" && shifted ? 12 : 0), 0, 100);
      const variation = (noise(seed, i + 200) - .5) * (config.proxy === "appearance" ? 8 : 4);
      const offset = config.proxy === "appearance" && event === "appearance-shift" && shifted ? 17 : 0;
      trace.push(record(i, reference, clamp(reference + variation + offset, 0, 100)));
    }
    return trace;
  }

  const actions = {
    baseline: "The input conditions were held at their baseline settings.",
    "actual-level-change": "The simulated waterline changed in the second interval.",
    "side-glare": "The lamp produced a reflection on the left of the frame in the second interval.",
    "target-step": "The requested water level changed in the second interval.",
    "outflow-disturbance": "The vessel lost water through an added virtual outflow in the second interval.",
    "command-step": "The valve travel command changed in the second interval.",
    "restricted-travel": "A travel restriction was introduced in the second interval.",
    "different-sample-set": "The second group contained different synthetic product samples.",
    "appearance-shift": "A lighting offset affected the appearance observations in the second group."
  };

  function run(options = {}, seedValue = 1) {
    const config = resolveConfig(options);
    const seed = resolveSeed(seedValue);
    const event = condition(config, seed);
    const unit = UNITS[config.track];
    let trace, calibration;
    if (config.track === "instruments") {
      calibration = calibrationFor(config, seed);
      trace = Array.from({ length: SAMPLE_COUNT }, (_, i) => {
        const frame = sampleCamera(config, seed, i, event, calibration);
        return { ...record(i, frame.reference, frame.measured), row: frame.row };
      });
    } else if (config.track === "controls") {
      trace = controlTrace(config, seed, event);
    } else if (config.track === "actuators") {
      trace = actuatorTrace(config, seed, event);
    } else {
      trace = applicationTrace(config, seed, event);
    }
    const errors = trace.map(item => Math.abs(item.reference - item.measured));
    const mean = range => round(range.reduce((sum, value) => sum + value, 0) / range.length);
    const last = trace[trace.length - 1];
    const metrics = {
      reference: last.reference, measured: last.measured, error: round(errors[errors.length - 1]),
      meanAbsoluteError: mean(errors), maxError: round(Math.max(...errors)),
      baselineError: mean(errors.slice(0, MIDPOINT)), challengeError: mean(errors.slice(MIDPOINT)),
      tolerance: TOLERANCES[config.track]
    };
    if (config.track === "application") {
      metrics.sampleFlags = trace.filter(v => v.measured >= config.threshold).length;
      metrics.flagDisagreements = trace.filter(v => (v.measured >= config.threshold) !== (v.reference >= config.threshold)).length;
    }
    const classification = metrics.challengeError > metrics.tolerance ? "discrepancy" : "within-tolerance";
    const summary = "Mean absolute difference in the second interval was " + metrics.challengeError.toFixed(1)
      + " " + unit + " across 12 samples (tolerance " + metrics.tolerance + " " + unit + ").";
    return {
      modelVersion: 1, track: config.track, scenario: config.scenario, config, seed, unit, metrics,
      trace, classification, fault: event, condition: actions[event], summary, ...(calibration ? { calibration } : {})
    };
  }

  function drawOpticalImage(canvas, config, seed, index) {
    const event = condition(config, seed);
    const frame = sampleCamera(config, seed, index, event, calibrationFor(config, seed));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const img = ctx.createImageData(WIDTH, HEIGHT);
    for (let i = 0; i < frame.pixels.length; i++) {
      const tone = frame.pixels[i];
      img.data.set([tone, tone, tone, 255], 4 * i);
    }
    ctx.putImageData(img, 0, 0);
    const center = stripColumn(config.strip);
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = "#1f3e38";
    ctx.strokeRect(center - 5, 6, 10, 106);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(center - 12, frame.row + .5);
    ctx.lineTo(center + 12, frame.row + .5);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fff5ec";
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#973d16";
    ctx.stroke();
    canvas.setAttribute("aria-label", "Virtual camera frame. The scan strip is " + config.strip + ". The marked edge is pixel row " + frame.row + ".");
  }

  function drawSignal(canvas, config, seed, index) {
    const { trace, unit } = run(config, seed);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = 320;
    canvas.height = 120;
    ctx.fillStyle = "#132a28";
    ctx.fillRect(0, 0, 320, 120);
    const x = i => 26 + i * 286 / (SAMPLE_COUNT - 1);
    const y = value => 101 - value * .81;
    ctx.font = "11px system-ui,sans-serif";
    ctx.fillStyle = "#d0e2db";
    ctx.fillText("100", 2, 22);
    ctx.fillText("0", 12, 101);
    ctx.fillText(unit, 2, 63);
    ctx.strokeStyle = "#385551";
    for (const value of [0, 50, 100]) {
      ctx.beginPath(); ctx.moveTo(25, y(value)); ctx.lineTo(314, y(value)); ctx.stroke();
    }
    for (const key of ["reference", "measured"]) {
      ctx.strokeStyle = key === "reference" ? "#eab886" : "#76dfce";
      ctx.setLineDash(key === "reference" ? [4, 3] : []);
      ctx.lineWidth = key === "reference" ? 2.5 : 1.5;
      ctx.beginPath();
      trace.slice(0, index + 1).forEach((pt, i) => i ? ctx.lineTo(x(i), y(pt[key])) : ctx.moveTo(x(i), y(pt[key])));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(x(index), y(trace[index][key]), 2, 0, 2 * Math.PI); ctx.fillStyle=ctx.strokeStyle; ctx.fill();
    }
    canvas.setAttribute("aria-label", "Sample " + (index + 1) + ". Reference " + trace[index].reference
      + " " + unit + ", measured " + trace[index].measured + " " + unit + ". Dashed reference and solid measured signal.");
  }

  function drawFrame(canvas, options = {}, seedValue = 1, sampleIndex = 0) {
    if (!canvas || typeof canvas.getContext !== "function") return;
    const config = resolveConfig(options);
    const seed = resolveSeed(seedValue);
    const index = Math.round(number(sampleIndex, 0, 0, SAMPLE_COUNT - 1));
    if (config.track === "instruments") drawOpticalImage(canvas, config, seed, index);
    else drawSignal(canvas, config, seed, index);
  }

  globalThis.ReactorExperiment = Object.freeze({ run, drawFrame, resolveConfig, sampleCount: SAMPLE_COUNT });
})();
