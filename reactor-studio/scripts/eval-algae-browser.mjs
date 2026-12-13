import assert from "node:assert/strict";
import { once } from "node:events";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { startWaterServer } from "../server/water-local.mjs";

async function playwrightModule() {
  const custom = process.env.PLAYWRIGHT_MODULE;
  if (custom) return import(isAbsolute(custom) ? pathToFileURL(custom).href : custom);
  for (const name of ["playwright", "playwright-core"]) {
    try {
      return await import(name);
    } catch (error) {
      if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    }
  }
  throw Error("Set PLAYWRIGHT_MODULE to a Playwright installation or install Playwright and Chromium.");
}

// An optional public origin exercises the same flow in a disposable guest
// context. The student notebook is local to this browser.
const { chromium } = await playwrightModule();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
});
const server = process.argv[2] ? null : startWaterServer({port: 0, filename: ":memory:", logStartup: false});
if (server) await once(server, "listening");
const root = server ? "http://127.0.0.1:" + server.address().port : new URL(process.argv[2]).origin;
const page = await browser.newPage({viewport: {width: 1440, height: 900}, reducedMotion: "reduce"});
page.setDefaultTimeout(12000);
const errors = [];
let requestedFilm = false;
page.on("request", request => {
  if (request.url().endsWith("/algae-design-walkthrough.mp4")) requestedFilm = true;
});
page.on("pageerror", error => errors.push(error.message));
page.on("response", response => {
  if (response.url().startsWith(root + "/") && response.status() >= 400) {
    errors.push(response.status() + " " + response.url());
  }
});
const field = id => page.locator("#" + id);

async function assertFits() {
  const clipped = await page.evaluate(() => {
    const controls = document.querySelectorAll("button, select, input, textarea, #panel");
    return [...controls].filter(el => {
      const box = el.getBoundingClientRect();
      return box.width && (box.left < -1 || box.right > innerWidth + 1);
    }).map(el => el.id);
  });
  assert.deepEqual(clipped, [], "One or more controls are outside the viewport");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

async function checkWalkthrough() {
  await page.goto(root);
  await page.locator('a[href="/reactors/algae#walkthrough"]').click();
  await page.waitForURL(root + "/reactors/algae#walkthrough");
  const video = field("algae-video");
  await video.waitFor();
  assert.ok(await video.evaluate(el => el.paused && el.controls && !el.autoplay && el.preload === "none"));
  assert.equal(await video.locator('track[kind="captions"][srclang="en"][default]').count(), 1);
  await video.press("Space");
  await page.waitForFunction(() => {
    const film = document.getElementById("algae-video");
    return !film.paused && film.currentTime > 0.25 && film.videoWidth > 0;
  });
  await field("algae-chapters").locator("button").last().click();
  await page.waitForFunction(() => {
    const film = document.getElementById("algae-video");
    const captions = film.querySelector('track[kind="captions"]').track;
    return !film.seeking && film.currentTime >= 119 &&
      Array.from(captions.activeCues ?? []).some(cue => cue.text.includes("first rule"));
  });
  await field("walkthrough").locator("summary").first().click();
  await page.waitForFunction(() => document.getElementById("algae-video").paused);
  assert.ok(await video.isHidden());
  await field("walkthrough").locator("summary").first().click();
  await field("close-walkthrough").click();
  await page.waitForURL(root + "/reactors/algae");
  assert.ok(await video.isHidden());
  assert.ok(await field("workbench").isVisible());
}

async function checkAnswer(first, second) {
  await field("answer-a").selectOption(first);
  await field("answer-b").selectOption(second);
  await field("check-answer").click();
}

async function checkWorkbench() {
  const panel = field("panel");
  await panel.focus();
  const initial = await panel.screenshot();
  await panel.press("ArrowRight");
  assert.ok(!initial.equals(await panel.screenshot()), "Rotating the reactor had no visible effect");
  await field("reset-view").click();
  const prompt = await field("guidance").innerText();
  await field("hint").click();
  assert.notEqual(await field("guidance").innerText(), prompt);
  assert.ok(await field("control-step").isDisabled());
  await field("code").click();
  const source = await field("source").inputValue();
  await field("source").fill("unknown()");
  await field("apply").click();
  await field("program-error").waitFor();
  await field("source").fill(source.replace("panel(40)", "panel(30)").replace("middle", "upper"));
  await field("apply").click();
  assert.match(await field("setup").innerText(), /30 mm.*upper/);
  await field("source").fill(source);
  await field("apply").click();
  await field("program-error").waitFor({state: "hidden"});
  await field("blocks").click();
}

async function checkTrial(test, prediction, estimate, reference) {
  await page.locator(`#cases [data-test="${test}"]`).click();
  if (prediction) {
    await field("measure").click();
    assert.match(await field("test-result").innerText(), /prediction/i);
    assert.doesNotMatch(await field("estimate").innerText(), /\d/);
    await field("prediction").selectOption(prediction);
  }
  await field("measure").click();
  assert.ok((await field("estimate").innerText()).includes(estimate), "Unexpected estimate for " + test);
  assert.doesNotMatch(await field("reference").innerText(), /\d/, "Sample leaked before reveal");
  await field("measure").click();
  assert.ok((await field("reference").innerText()).includes(reference), "Wrong independent sample for " + test);
  assert.ok(await field("control-step").isDisabled(), "Lighting unlocked before checking the sensor");
}

async function checkSensor(paired) {
  assert.ok(await page.locator('#cases [data-test="dense"]').isDisabled());
  await checkTrial("base", "", "0.40", "0.40");
  assert.ok(await field("assessment").isHidden());
  await checkTrial("dim", "same", paired ? "0.40" : "0.80", "0.40");
  await checkTrial("dense", "higher", "0.80", "0.80");
  await field("assessment").waitFor();
  if (!paired) {
    await checkAnswer("dense", "ambiguous");
    assert.ok(await field("next").isHidden(), "A wrong explanation unlocked the next design");
    assert.ok(await field("control-step").isDisabled());
    assert.ok((await field("feedback").innerText()).trim());
    await checkAnswer("dim", "ambiguous");
  } else {
    await checkAnswer("same", "higher");
  }
  await field("next").click();
}

async function checkLighting() {
  await field("control-trials").waitFor();
  await field("run").click();
  assert.ok(await field("timeline").isHidden(), "A run started without a forecast");
  await field("forecast").selectOption("full");
  await field("run").click();
  await field("timeline").waitFor();
  assert.equal(await field("history").locator("tbody tr").count(), 1);
  assert.ok(await field("assessment").isHidden());
  await field("hour").press("Home");
  assert.equal(await field("hour").inputValue(), "0");
  assert.equal(await field("budget").getAttribute("value"), "0");
  await field("play").click();
  await page.waitForFunction(() => Number(document.getElementById("hour").value) > 0);
  await field("play").click();
  assert.equal(await field("play").innerText(), "Replay");
  await field("hour").evaluate(slider => {
    slider.value = "6";
    slider.dispatchEvent(new Event("input"));
  });
  assert.match(await field("decision").innerText(), /previous estimate.*60%/i);
  await field("hour").press("End");
  assert.equal(await field("hour").inputValue(), "12");
  assert.equal(await field("budget").getAttribute("value"), "57");

  await field("forecast").selectOption("early");
  await field("run").click();
  assert.equal(await field("history").locator("tbody tr").count(), 1, "Accepted a duplicate rule");
  await field("low").fill("45");
  await field("high").fill("90");
  await field("forecast").selectOption("early");
  await field("run").click();
  const history = await field("history").innerText();
  assert.match(history, /12\.00\s+57\.0\s+0\.949/);
  assert.match(history, /9\.67\s+60\.0\s+0\.868/);
  await checkAnswer("2", "yes");
  assert.ok(await field("check-answer").isVisible(), "An early cutoff was graded as a full run");
  await checkAnswer("1", "no");
  assert.ok(await field("check-answer").isVisible(), "An incorrect prediction comparison was accepted");
  await checkAnswer("1", "yes");
  assert.equal(await field("reflection").innerText(), "Lighting challenge complete");
  assert.match(await field("feedback").innerText(), /Run 1.*supported/);
  await page.reload();
  await field("workbench").waitFor();
  assert.ok(await field("control-step").isEnabled());
  await field("control-step").click();
  assert.equal(await field("history").innerText(), history);
  await assertFits();

  await field("sensor-step").click();
  const sensorHistory = await field("history").innerText();
  await field("depth").press("ArrowRight");
  assert.equal(await field("depth").inputValue(), "45");
  assert.ok(await field("control-step").isDisabled());
  assert.ok(await field("assessment").isHidden());
  assert.equal(await field("history").locator("tbody tr").count(), 0);
  await field("depth").press("ArrowLeft");
  assert.equal(await field("depth").inputValue(), "40");
  assert.equal(await field("history").innerText(), sensorHistory);
  await field("control-step").click();
  assert.equal(await field("history").innerText(), history);
  assert.equal(await field("reflection").innerText(), "Lighting challenge complete");
  await field("code").click();
  await field("source").fill("led = switch_at(0.4, 50, 50)");
  await field("apply").click();
  await field("forecast").selectOption("early");
  await field("run").click();
  await checkAnswer("3", "no");
  assert.equal(await field("reflection").innerText(), "Lighting challenge complete");
  assert.match(await field("feedback").innerText(), /Run 3.*overturned/);
  await field("blocks").click();
  assert.equal(await field("threshold").inputValue(), "0.4");
  assert.equal(await field("low").inputValue(), "50");
  assert.equal(await field("high").inputValue(), "50");
  await field("low").fill("40");
  await field("high").fill("40");
  await field("forecast").selectOption("full");
  await field("run").click();
  assert.ok(await field("assessment").isHidden(), "Two constant settings did not exercise sensor feedback");
  assert.match(await field("run-result").innerText(), /neither rule switched/i);
}

try {
  await page.goto(root);
  await page.locator('a[href="/reactors/algae"]').first().click();
  await page.waitForURL(root + "/reactors/algae");
  await field("workbench").waitFor();
  assert.ok(!requestedFilm, "Opening the workbench downloaded the optional walkthrough");
  assert.ok(await field("algae-video").isHidden());
  await checkWalkthrough();
  assert.ok(await field("control-step").isDisabled(), "Watching the film granted sensor credit");
  console.log("PASS optional walkthrough link, playback, captioned chapter seek and pause on collapse");
  await assertFits();
  await checkWorkbench();
  await checkSensor(false);
  console.log("PASS signed-out entry, code validation, hidden samples and first evidence check");
  await page.setViewportSize({width: 390, height: 844});
  await assertFits();
  await checkSensor(true);
  console.log("PASS paired detector retested on a narrow screen with a corrected dim reading");
  await checkLighting();
  assert.deepEqual(errors, [], "Browser or HTTP errors");
  console.log("PASS feedback, replay, energy cutoff, explanation grading, per-geometry notebook and phone layout");
} finally {
  await browser.close();
  if (server) await new Promise(done => server.close(done));
}
