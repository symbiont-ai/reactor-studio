import assert from "node:assert/strict";
import { distekCues } from "../public/water-distek-cues.js";
import { cytivaCues } from "../public/water-cytiva-cues.js";

const cueNames = ["intro", "sample", "reading", "decision", "harvest"];
const scripts = {distek:distekCues, cytiva:cytivaCues};
const normalize = str => str.replace(/\s+/g, " ").trim();

async function checkRecordings(page, root, device) {
  const media = await page.evaluate(async ({names, device}) => {
    const context = new OfflineAudioContext(1, 1, 24000);
    const reports = [];
    for (const name of names) {
      const path = "/water-" + device + "-" + name + ".mp3";
      const response = await fetch(path);
      const raw = await response.arrayBuffer();
      const decoded = await context.decodeAudioData(raw.slice(0));
      const samples = decoded.getChannelData(0);
      let sum = 0;
      let count = 0;
      for (let i = 0; i < samples.length; i += 37) {
        sum += samples[i] ** 2;
        count++;
      }
      const range = await fetch(path, {headers: {Range: "bytes=16-79"}});
      const chunk = new Uint8Array(await range.arrayBuffer());
      const expected = new Uint8Array(raw, 16, 64);
      reports.push({
        url: response.url, status: response.status, type: response.headers.get("Content-Type"),
        tags: new TextDecoder().decode(raw.slice(0, 512)),
        duration: decoded.duration, rms: Math.sqrt(sum / count),
        rangeMatches: range.status === 206 && chunk.length === expected.length &&
          chunk.every((byte, i) => byte === expected[i])
      });
    }
    return reports;
  }, {names:cueNames, device});
  for (const [i, clip] of media.entries()) {
    assert.equal(clip.url, root + "/water-" + device + "-" + cueNames[i] + ".mp3");
    assert.equal(clip.status, 200);
    assert.match(clip.type, /^audio\//i);
    assert.ok(clip.tags.includes("Kokoro v1.0, voice af_heart") && clip.tags.includes(scripts[device][cueNames[i]].title),
      "Recording should identify the selected voice and the current cue");
    assert.ok(clip.duration > 1 && clip.rms > .002 && clip.rangeMatches,
      "Expected audible, seekable recording: " + JSON.stringify(clip));
  }
  return media.map(clip => clip.duration);
}

export async function checkManufacturingGuide(page, root, device) {
  const other = device === "distek" ? "cytiva" : "distek";
  const requests = [];
  const onRequest = request => {
    if (/\/water-(?:distek|cytiva)-\w+\.mp3$/.test(new URL(request.url()).pathname)) requests.push(request.url());
  };
  page.on("request", onRequest);
  try {
    await runGuidedDemo(page, root, device, requests);
    assert.ok(requests.every(url => !url.includes("water-" + other + "-")), device + " played audio for " + other);
    requests.length = 0;
    await page.locator("#demo-device-" + other).click();
    await page.waitForURL(root + "/reactors/" + other);
    await page.locator("#manufacturing-guide").waitFor({state:"visible"});
    assert.ok(await page.locator("#guide-audio").evaluate(el => el.paused && !el.currentSrc));
    assert.equal(requests.length, 0, "Switching devices started or loaded unrequested narration");
  } finally {
    page.off("request", onRequest);
  }
  await checkVoiceRecovery(page.context().browser(), root, device);
}

async function runGuidedDemo(page, root, device, requests) {
  const perfusion = device === "cytiva";
  const get = id => page.locator("#" + id);
  const guide = get("manufacturing-guide");
  const audio = get("guide-audio");
  const timeline = get("demo-progress");
  const heard = new Map();
  const waitFor = (predicate, value) => page.waitForFunction(predicate, value, {timeout: 9000});
  async function playing(name) {
    await waitFor(({cue, device}) => {
      const player = document.getElementById("guide-audio");
      return document.getElementById("manufacturing-guide").dataset.cue === cue &&
        player.currentSrc.endsWith("/water-" + device + "-" + cue + ".mp3") &&
        !player.paused && !player.muted && player.readyState >= 2 && player.currentTime > .1;
    }, {cue:name, device});
    const caption = normalize(await get("guide-caption").innerText());
    assert.equal(caption, normalize(scripts[device][name].text), "Caption must match the script used to record " + name);
    heard.set(name, caption);
  }
  // Keep real play/pause/ended semantics without waiting through every sentence aloud.
  async function finishClip() {
    await audio.evaluate(el => { el.currentTime = Math.max(0, el.duration - .25); });
    await waitFor(() => document.getElementById("guide-audio").ended);
  }
  async function at(progress) {
    await waitFor(value => Number(document.getElementById("demo-progress").value) === value, progress);
  }
  async function seek(progress) {
    await timeline.focus();
    if (progress >= 90) {
      await page.keyboard.press("End");
      for (let i = 100; i > progress; i--) await page.keyboard.press("ArrowLeft");
    } else {
      await page.keyboard.press("Home");
      for (let i = 0; i < Math.floor(progress / 10); i++) await page.keyboard.press("PageUp");
      for (let i = 0; i < progress % 10; i++) await page.keyboard.press("ArrowRight");
    }
    await at(progress);
  }

  await page.goto(root + "/reactors/" + device);
  await guide.waitFor({state:"visible"});
  assert.ok(await audio.evaluate(el => el.paused && !el.currentSrc));
  assert.equal(requests.length, 0, "Media requested before opting into the guided demo");
  const durations = await checkRecordings(page, root, device);
  await get("demo-speed").selectOption("4");
  await get("guide-toggle").focus();
  await page.keyboard.press("Enter");
  await playing("intro");
  await get("guide-listen").click();
  assert.ok(await audio.evaluate(el => el.paused));
  await get("guide-listen").click();
  await playing("intro");
  await finishClip();
  await at(34);
  await playing("sample");
  if (perfusion) {
    assert.ok(parseFloat(await get("demo-collected-volume").innerText()) > 0, "The sampling invitation came before the pool contained liquid");
    assert.match(await get("guide-sample").innerText(), /harvest/i);
  }
  assert.equal(await get("demo-play-text").innerText(), "Play run");
  await finishClip();
  assert.equal(Number(await timeline.inputValue()), 34);
  await get("guide-listen").click();
  await playing("sample");
  assert.ok(await audio.evaluate(el => el.currentTime < 2), "Replay did not start at the beginning");
  await get("guide-sample").click();
  await playing("reading");
  assert.match(await get("demo-assay").innerText(), /34%.*U\/L/);
  await get("guide-continue").click();
  await at(75);
  await playing("decision");
  assert.equal(await get("demo-play-text").innerText(), "Play run");
  assert.equal(await get("demo-outcome").isVisible(), false);
  await get("demo-sample").click();
  await playing("reading");
  assert.match(await get("demo-assay").innerText(), /75%.*U\/L/);
  assert.match(await get("guide-status").innerText(), /75%.*U\/L.*34%.*U\/L/s);
  const history = get("demo-samples");
  await history.locator("summary").click();
  const rows = await history.locator("tbody tr").evaluateAll(trs => trs.map(tr => Array.from(tr.cells, td => td.textContent)));
  assert.equal(rows.length, 2);
  for (const [i, point] of [34,75].entries()) {
    assert.equal(rows[i][0], point + "%");
    assert.equal(rows[i][1], perfusion ? "Harvest pool" : "Glass vessel");
  }
  if (perfusion) {
    const concentration = Number(rows[1][2]);
    const poolVolume = Number(rows[1][3]);
    const collected = parseFloat(await get("demo-collected").innerText());
    assert.equal(poolVolume, parseFloat(await get("demo-collected-volume").innerText()));
    assert.ok(poolVolume > Number(rows[0][3]) && concentration > 0);
    // The virtual assay rounds concentration and includes small observation error.
    assert.ok(Math.abs(concentration * poolVolume - collected) < collected * .03, "Pool assay did not estimate the collected amount");
    assert.ok(Math.abs(concentration - parseFloat(await get("demo-concentration").innerText())) > 1,
      "The sample reported vessel concentration while the student sampled the pooled harvest");
    assert.match(await get("guide-harvest").innerText(), /stop collection/i);
  }
  await get("guide-harvest").click();
  await playing("harvest");
  assert.ok(await get("demo-outcome").isVisible());
  assert.match(await get("outcome-copy").innerText(), /75%/);
  if (perfusion) {
    assert.match(await get("outcome-copy").innerText(), /remain.*reactor/i);
    assert.ok(parseFloat(await get("demo-product-in-vessel").innerText()) > 0);
  }
  assert.equal(Number(await timeline.getAttribute("max")), 75);

  await get("guide-transcript").locator("summary").click();
  const transcript = normalize(await get("guide-transcript").innerText());
  assert.deepEqual([...heard.keys()], cueNames, "All five spoken events should have been heard");
  for (const [name, caption] of heard) {
    assert.ok(transcript.includes(caption), "Transcript omits spoken caption for " + name);
  }
  await get("guide-transcript").locator("summary").click();
  await get("demo-restart").click();
  await playing("intro");
  await at(0);
  assert.equal(Number(await timeline.getAttribute("max")), 100);
  assert.equal(await history.isVisible(), false);
  await seek(95);
  assert.ok(await audio.evaluate(el => el.paused), "Scrub left intro playing");
  await get("demo-play").click();
  await at(100);
  await playing("harvest");
  assert.match(await get("outcome-copy").innerText(), /100%/);
  if (perfusion) {
    assert.ok(parseFloat(await get("demo-product-in-vessel").innerText()) > 0, "Closing collection emptied the reactor");
    await get("demo-restart").click();
    await seek(33);
    assert.equal(parseFloat(await get("demo-collected-volume").innerText()), 0);
    const readsBefore = requests.filter(url => url.endsWith("-reading.mp3")).length;
    if (await get("demo-sample").isEnabled()) await get("demo-sample").click();
    assert.match(await get("demo-assay").innerText(), /empty|no liquid|before.*collect|collect.*begins/i);
    assert.doesNotMatch(await get("demo-assay").innerText(), /[\d.]\s*U\/L/);
    assert.notEqual(await guide.getAttribute("data-cue"), "reading");
    assert.equal(requests.filter(url => url.endsWith("-reading.mp3")).length, readsBefore);
    assert.equal(await history.locator("tbody tr").count(), 0, "Empty harvest produced a fabricated sample");
    await get("demo-harvest").click();
    await playing("harvest");
    assert.equal(parseFloat(await get("demo-collected").innerText()), 0);
    assert.equal(parseFloat(await get("demo-collected-volume").innerText()), 0);
    assert.ok(parseFloat(await get("demo-product-in-vessel").innerText()) > 0);
  }

  await get("guide-toggle").click();
  assert.ok(await audio.evaluate(el => el.paused));
  await get("demo-restart").click();
  await seek(33);
  await get("demo-play").click();
  await waitFor(() => Number(document.getElementById("demo-progress").value) >= 36);
  assert.ok(await audio.evaluate(el => el.paused));
  console.log("PASS", device, "spoken walkthrough: five decoded Heart recordings (" +
    durations.map(value => value.toFixed(1) + " s").join(", ") +
    "), verified sample source and history, guided decisions, pause/replay, transcript, scrubbing, restart and guide off");
}

async function checkVoiceRecovery(browser, root, device) {
  const page = await browser.newPage();
  try {
    const track = "**/water-" + device + "-intro.mp3";
    await page.route(track, route => route.fulfill({status: 200, contentType: "audio/mpeg", body: "incomplete audio file"}));
    await page.goto(root + "/reactors/" + device);
    await page.locator("#guide-toggle").click();
    await page.waitForFunction(() => document.getElementById("guide-status").textContent.includes("could not play"), null, {timeout: 8000});
    assert.equal(normalize(await page.locator("#guide-caption").innerText()), normalize(scripts[device].intro.text));
    assert.equal(await page.locator("#guide-continue").isVisible(), true);
    assert.equal(await page.locator("#demo-progress").inputValue(), "0");
    await page.unroute(track);
    await page.locator("#guide-listen").click();
    await page.waitForFunction(() => {
      const audio = document.getElementById("guide-audio");
      return !audio.paused && audio.currentTime > .2 && !audio.error;
    }, null, {timeout: 6000});
    assert.doesNotMatch(await page.locator("#guide-status").innerText(), /could not play/);
    await page.locator("#guide-audio").evaluate(el => { el.currentTime = el.duration - .25; });
    await page.waitForFunction(() => Number(document.getElementById("demo-progress").value) > 0, null, {timeout: 5000});
  } finally {
    await page.close();
  }
}
