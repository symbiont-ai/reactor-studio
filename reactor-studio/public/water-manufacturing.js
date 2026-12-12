import {createWaterScene} from "./water-scene.js";
import {simulateDemo, sampleDemo} from "./water-manufacturing-model.js";
import {manufacturingCases} from "./water-manufacturing-cases.js";
import {createManufacturingGuide} from "./water-manufacturing-guide.js";
import {setupProcessIntroduction} from "./water-manufacturing-intro.js";
import {createIntroCheck} from "./water-intro-check.js";
import {openLessonNotebook} from "./water-lesson-notebook.js";
import {distekCues} from "./water-distek-cues.js";
import {cytivaCues} from "./water-cytiva-cues.js";
import {parseReactorPath, reactorPath} from "./water-reactor-routes.js";

const id = (name) => document.getElementById(name);
const {device, inLessons, lessonId} = parseReactorPath(location.pathname);
const notebook = openLessonNotebook(device);
const checkIn = createIntroCheck(device, notebook);
const perfusion = device === "cytiva";
const info = manufacturingCases[device];
const reference = simulateDemo(device);
const finalReference = reference[100];
const stages = reference.filter((frame, i) => i === 0 || frame.phase !== reference[i - 1].phase);
const scene = createWaterScene(id("demo-viewport"));
const slider = id("demo-progress");
const plot = id("demo-trace");
const samples = new Map();
const lessonSamples = new Map();
let runId = crypto.randomUUID();
let runStarted = false;
let frames = reference;
let progress = 0;
let end = 100;
let timer = null;

function setText(name, text) { id(name).textContent = text; }

function amount(value, unit, digits = 1) {
  if (value === null) return "—";
  return value.toLocaleString("en-US", {minimumFractionDigits:digits,maximumFractionDigits:digits}) + " " + unit;
}

function setCase() {
  document.title = info.product + " · Reactor Studio";
  id("demo-device-" + device).setAttribute("aria-current", "page");
  setText("demo-title", info.product);
  setText("demo-intro", info.intro);
  setText("demo-mode", info.mode);
  setText("vessel-heading", info.device);
  setText("decision-heading", perfusion ? "When would you stop collection?" : "When would you harvest?");
  setText("demo-question", perfusion
    ? "Sample the pooled liquid to measure its antibody concentration. Decide whether to keep collecting or close the collection."
    : "Test a sample from the vessel. You can collect the batch now or let the culture make more protein.");
  setText("demo-harvest", perfusion ? "Stop collection" : "Harvest batch");
  if (perfusion) {
    setText("guide-caption", "Follow the cells back to the reactor and the antibody into the harvest bag. The guided run pauses for a sample and a collection decision.");
    setText("guide-sample", "Sample harvest");
    setText("demo-sample", "Sample harvest");
    setText("guide-harvest", "Stop collection");
    setText("sample-product-heading", "Antibody (U/L)");
    setText("sample-volume-heading", "Pool volume (L)");
    id("cell-return").hidden = false;
  }
  setText("demo-inputs", info.inputs);
  setText("demo-destination", info.destination);
  setText("demo-evidence", info.evidence);
  for (const source of info.sources) {
    const row = document.createElement("li");
    const link = document.createElement("a");
    link.href = source.url;
    link.textContent = source.title;
    row.append(link);
    id("demo-source-list").append(row);
  }
  const path = perfusion
    ? ["Fresh medium", "Reactor bag", "Cell filter", "Harvest pool"]
    : ["Nutrient feed", "Glass vessel", "Batch harvest"];
  for (const station of path) {
    const item = document.createElement("li");
    item.textContent = station;
    id("demo-flow").append(item);
  }
}

function drawPlot() {
  const ctx = plot.getContext("2d");
  const bounds = plot.getBoundingClientRect();
  if (!ctx || bounds.width < 2 || bounds.height < 2) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);
  if (plot.width !== Math.round(width * dpr) || plot.height !== Math.round(height * dpr)) {
    plot.width = Math.round(width * dpr);
    plot.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const left = 35, right = width - 7, top = 10, bottom = height - 17;
  const peak = Math.max(...reference.map(frame => Math.max(frame.vesselU, frame.collectedU)));
  const scaleUnit = 10 ** Math.floor(Math.log10(Math.max(peak, 1)));
  const max = Math.ceil(peak / scaleUnit) * scaleUnit;
  const x = (p) => left + p / 100 * (right - left);
  const y = (v) => bottom - v / max * (bottom - top);
  ctx.font = "10px 'Segoe UI',Arial,sans-serif";
  ctx.textAlign = "right";
  for (const level of [0, max / 2, max]) {
    ctx.strokeStyle = "#d4dbcf";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(left, y(level)); ctx.lineTo(right, y(level)); ctx.stroke();
    ctx.fillStyle = "#526258";
    ctx.fillText(String(level), left - 5, y(level) + 3);
  }
  ctx.setLineDash([]);
  ctx.textAlign = "left"; ctx.fillText("0%", left, height - 2);
  ctx.textAlign = "right"; ctx.fillText("100%", right, height - 2);
  ctx.strokeStyle = "#aab7a8";
  ctx.beginPath(); ctx.moveTo(x(progress), top); ctx.lineTo(x(progress), bottom); ctx.stroke();
  function line(field, color, dashed) {
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.3;
    ctx.setLineDash(dashed ? [6, 3] : []); ctx.beginPath();
    for (let i = 0; i <= progress; i++) {
      const point = [x(i), y(frames[i][field])];
      if (i === 0) ctx.moveTo(...point); else ctx.lineTo(...point);
    }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x(progress), y(frames[progress][field]), 2.8, 0, Math.PI * 2); ctx.fill();
  }
  line("collectedU", "#996024", true);
  line("vesselU", "#185749", false);
}

function drawSampleHistory(observations) {
  const history = id("demo-samples");
  history.hidden = observations.length === 0;
  const body = history.querySelector("tbody");
  const key = observations.map(sample => sample.site + "-" + sample.progress).join(",");
  if (body.dataset.samples === key) return;
  body.dataset.samples = key;
  body.replaceChildren();
  for (const sample of observations) {
    const row = body.insertRow();
    for (const value of [sample.progress + "%", sample.label,
      sample.detection === "below-range" ? "< 0.5" : sample.readingUPerL.toFixed(1), sample.volumeL.toFixed(2)]) {
      row.insertCell().textContent = value;
    }
  }
}

function drawAssay(frame) {
  const output = id("demo-assay");
  const observations = [...samples.values()].filter(sample => sample.progress <= progress)
    .sort((a, b) => a.progress - b.progress);
  drawSampleHistory(observations);
  const latest = observations.at(-1);
  if (!latest) {
    let prompt = frame.harvested ? "Inspect the receiver with a sample." : "No sample taken at this point in the run.";
    if (perfusion && frame.collectedL === 0) {
      prompt = frame.harvested ? "Collection ended with an empty harvest bag." : "The harvest bag is empty. Sample once liquid reaches it.";
    }
    if (output.textContent !== prompt) output.textContent = prompt;
    return;
  }
  const reading = latest.detection === "below-range" ? "Below 0.5 U/L" : amount(latest.readingUPerL,"U/L");
  const report = latest.status === "available" ? reading + ". " : "";
  const message = latest.label + " sample at " + latest.progress + "% · " + report + latest.message;
  if (output.textContent !== message) output.textContent = message;
}

function draw() {
  const frame = frames[progress];
  if (progress > 0) runStarted = true;
  slider.max = String(end);
  slider.value = String(progress);
  slider.setAttribute("aria-valuetext", progress + "% of the demonstration. " + frame.title);
  setText("end-label", end === 100 ? "End of run" : "Collection closed at " + end + "%");
  setText("demo-clock", progress + "% of run");
  setText("demo-phase", frame.title);
  setText("demo-phase-description", frame.description);
  setText("demo-product-in-vessel", amount(frame.vesselU, "U"));
  setText("demo-collected", amount(frame.collectedU, "U"));
  setText("demo-vessel-volume", amount(frame.volumeL, "L", 2));
  setText("demo-feed-volume", amount(frame.feedL, "L", 2));
  setText("demo-collected-volume", amount(frame.collectedL, "L", 2));
  setText("demo-concentration", amount(frame.titerUPerL, "U/L"));
  setText("demo-play-text", timer ? "Pause" : progress === end ? "Replay run" : "Play run");
  setText("demo-play-icon", timer ? "Ⅱ" : "▶");
  id("demo-next").disabled = progress === end;
  id("demo-harvest").disabled = progress === 0 || frame.harvested;
  const feedFraction = Math.max(0, 1 - frame.feedL / finalReference.feedL);
  const harvestFraction = Math.min(1, frame.collectedL / finalReference.collectedL);
  scene.update({
    origin:device, fill_L:frame.volumeL, assembly:{vessel:true,probe:true,heater:true,camera:false,mount:false},
    processView:{
      feedFraction,harvestFraction,progress:frame.batchProgress,
      exchangeActive:perfusion && frame.phase === 2,
      feedActive:!frame.harvested && frame.progress >= 34 && (perfusion || frame.progress <= 82)
    }
  }, null);
  plot.setAttribute("aria-label", "At " + progress + "%, vessel product is " + amount(frame.vesselU,"U") + " and collected product is " + amount(frame.collectedU,"U") + ".");
  drawPlot();
  drawAssay(frame);

  id("demo-outcome").hidden = !frame.harvested;
  if (frame.harvested) {
    const emptyPool = perfusion && frame.collectedL === 0;
    const heading = perfusion ? "Perfusion harvest collected" : "Batch transferred to harvest";
    setText("outcome-heading", emptyPool ? "Collection stopped before liquid reached the bag" : heading);
    let result = "At " + progress + "%, your receiver holds " + amount(frame.collectedL,"L",2) + " of liquid containing " + amount(frame.collectedU,"U") + " of " + (perfusion ? "antibody." : "reference protein.");
    if (perfusion) result += " Another " + amount(frame.vesselU, "U") + " remains in the reactor bag.";
    if (end < 100) result += " For comparison, the full-length teaching run collects " + amount(finalReference.collectedU,"U") + ".";
    setText("outcome-copy", emptyPool ? result : result + " The collected liquid goes to downstream processing.");
  }
}

function pause() {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

function seek(position, {notify = true, audible = false} = {}) {
  pause();
  progress = Math.max(0, Math.min(end, Math.round(position)));
  draw();
  if (notify) guide.seek(audible);
}

function play() {
  id("intro-video").pause();
  id("intro-check-audio").pause();
  pause();
  if (progress === end) progress = 0;
  timer = setInterval(() => {
    progress++;
    if (progress >= end) { progress = end; pause(); }
    draw();
    guide.step();
  }, 300 / Number(id("demo-speed").value));
  draw();
  guide.play();
}

function restart() {
  frames = reference;
  end = 100;
  samples.clear();
  lessonSamples.clear();
  runId = crypto.randomUUID();
  runStarted = false;
  seek(0, {notify:false});
  guide.restart();
}

setCase();
const guide = createManufacturingGuide({
  device, cues:perfusion ? cytivaCues : distekCues,
  samplePoint:reference.find(frame => (perfusion ? frame.collectedL : frame.feedL) > 0).progress,
  frameAtCursor: () => frames[progress],
  sampleAtCursor: () => samples.has((perfusion ? "pool-" : "vessel-") + progress),
  runIsPlaying: () => timer !== null,
  playRun: play,
  pauseRun: () => { pause(); draw(); }
});
setupProcessIntroduction({device, inLessons, product:info.product, checkIn, pauseWorkbench() {
  pause();
  draw();
  guide.pause();
}});
id("demo-play").addEventListener("click", () => {
  if (timer === null) play();
  else { pause(); draw(); guide.pause(); }
});
id("demo-speed").addEventListener("change", () => { if (timer !== null) play(); });
id("demo-next").addEventListener("click", () => {
  const next = stages.find(frame => frame.progress > progress);
  seek(next ? Math.min(next.progress, end) : end, {audible:true});
});
id("demo-restart").addEventListener("click", restart);
id("outcome-replay").addEventListener("click", () => { restart(); id("demo-play").focus(); });
slider.addEventListener("input", () => seek(Number(slider.value)));
id("demo-sample").addEventListener("click", () => {
  pause();
  const frame = frames[progress];
  const sample = sampleDemo(device, frames, progress);
  if (inLessons) lessonSamples.set(progress + "/" + frame.harvested, sample);
  if (sample.status === "unavailable") {
    draw();
    setText("demo-assay", sample.message);
    guide.sampled(sample, sample.message);
    return;
  }
  sample.volumeL = sample.site === "vessel" ? frame.volumeL : frame.collectedL;
  samples.set(sample.site + "-" + progress, sample);
  draw();
  const describeSample = item => {
    const reading = item.detection === "below-range" ? "below 0.5 U/L" : amount(item.readingUPerL, "U/L");
    const location = item.site === "vessel" ? "vessel" : item.label.toLowerCase();
    return item.progress + "% · " + reading + " · " + amount(item.volumeL, "L", 2) + " in the " + location + ".";
  };
  const previous = [...samples.values()]
    .filter(item => item.site === sample.site && item.progress < progress)
    .sort((a, b) => b.progress - a.progress)[0];
  const report = "Sample at " + describeSample(sample) + (previous ? " Previous sample at " + describeSample(previous) : "");
  guide.sampled(sample, report);
});
id("demo-harvest").addEventListener("click", () => {
  if (progress < 1 || progress >= end) return;
  end = progress;
  frames = simulateDemo(device, {harvestAt:end});
  for (const [key, sample] of samples) if (sample.progress > end) samples.delete(key);
  seek(end, {audible:true});
  id("outcome-replay").focus({preventScroll:true});
});
id("orbit-left").addEventListener("click", () => scene.orbit(-13));
id("orbit-right").addEventListener("click", () => scene.orbit(13));
id("view-reset").addEventListener("click", () => scene.reset());
new ResizeObserver(drawPlot).observe(plot);
document.addEventListener("visibilitychange", () => { if (document.hidden && timer !== null) { pause(); draw(); guide.pause(); } });
draw();

id("lesson-demo-link").href = reactorPath(device);
id("lesson-path-link").href = reactorPath(device, true);
id(inLessons ? "lesson-path-link" : "lesson-demo-link").setAttribute("aria-current", "page");
if (inLessons) {
  for (const name of ["distek", "cytiva"]) id("demo-device-" + name).href = reactorPath(name, true);
  document.title = info.device + " lessons · Reactor Studio";
  document.querySelector(".topline .eyebrow").textContent = "Manufacturing lessons";
  const {openDeviceLessons} = await import("./water-lessons.js");
  const curriculum = perfusion ? (await import("./water-cytiva-lessons.js")).cytivaLessons
    : (await import("./water-distek-lessons.js")).distekLessons;
  await checkIn.ready;
  openDeviceLessons({device, deviceName:info.device, lessons:curriculum, lessonId, checkIn, storage:await notebook, startedRun: () => runStarted ? runId : null, capture() {
    if (timer !== null) { pause(); draw(); guide.pause(); }
    const {harvested, volumeL, vesselU, collectedL, collectedU, feedL, titerUPerL} = frames[progress];
    const observation = lessonSamples.get(progress + "/" + harvested);
    const sample = observation ? {
      progress, site:observation.site, status:observation.status,
      detection:observation.detection, readingUPerL:observation.readingUPerL
    } : null;
    return {runId, progress, harvested, volumeL, vesselU, collectedL, collectedU, feedL, titerUPerL, sample};
  }});
}
