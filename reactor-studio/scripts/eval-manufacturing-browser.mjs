import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startWaterServer } from "../server/water-local.mjs";
import { checkManufacturingGuide } from "./eval-manufacturing-guides.mjs";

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
  throw Error("Set PLAYWRIGHT_MODULE to an existing Playwright installation, or install Playwright and Chromium.");
}

const { chromium } = await playwrightModule();
const screenshotDir = fileURLToPath(new URL("../.sites-runtime/manufacturing-browser/", import.meta.url));
await mkdir(screenshotDir, {recursive: true});
const browser = await chromium.launch({
  headless: true,
  args: ["--autoplay-policy=document-user-activation-required"],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})
});
const server = startWaterServer({port: 0, filename: ":memory:", logStartup: false});
await once(server, "listening");
const root = "http://127.0.0.1:" + server.address().port;
const page = await browser.newPage({viewport: {width: 360, height: 800}, reducedMotion: "reduce"});
page.setDefaultTimeout(6500);
const errors = [];
page.on("pageerror", error => errors.push(error.message));
page.on("console", entry => { if (entry.type() === "error") errors.push(entry.text()); });
page.on("response", res => {
  if (res.url().startsWith(root + "/") && res.status() >= 400) errors.push(res.status() + " " + res.url());
});
const field = name => page.locator("#demo-" + name);
const entryLink = id => page.locator('#manufacturing-intro a[href="/reactors/' + id + '"]');

async function tabTo(node) {
  await node.waitFor({state: "visible"});
  for (let i = 0; i < 90; i++) {
    if (await node.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw Error("Unreachable by keyboard: " + await node.textContent());
}

async function keyActivate(node) {
  await tabTo(node);
  await page.keyboard.press("Enter");
}

async function metric(name) {
  const str = (await field(name).innerText()).replaceAll(",", "");
  const matches = str.match(/[-+]?\d+(?:\.\d+)?/);
  assert.ok(matches, "Missing numeric readout in " + name + ": " + str);
  return Number(matches[0]);
}

async function waitForProgress(predicate, timeout = 6500) {
  await page.waitForFunction(({min, max}) => {
    const value = Number(document.querySelector("#demo-progress").value);
    return value >= min && value <= max;
  }, predicate, {timeout});
}

async function seekTo(percent) {
  const slider = field("progress");
  await tabTo(slider);
  // Drive the actual range input with the keyboard and preserve native change events.
  if (percent === 0 || percent === 100) {
    await page.keyboard.press(percent === 0 ? "Home" : "End");
  } else {
    let current = Number(await slider.inputValue());
    for (let tries = 0; current !== percent && tries < 105; tries++) {
      const distance = percent - current;
      const key = Math.abs(distance) >= 10
        ? (distance > 0 ? "PageUp" : "PageDown")
        : (distance > 0 ? "ArrowRight" : "ArrowLeft");
      await page.keyboard.press(key);
      const next = Number(await slider.inputValue());
      assert.notEqual(next, current, "Replay cursor ignored " + key);
      current = next;
    }
  }
  assert.equal(Number(await slider.inputValue()), percent);
}

async function assertFits() {
  const geometry = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    controls: [...document.querySelectorAll("main button, main select, input[type=range], #demo-viewport")]
      .filter(el => el.getClientRects().length > 0)
      .map(el => {
        const box = el.getBoundingClientRect();
        return {id: el.id || el.textContent, left: box.left, right: box.right, width: box.width};
      })
  }));
  assert.ok(geometry.document <= geometry.viewport + 1, "Page overflow: " + JSON.stringify(geometry));
  for (const box of geometry.controls) {
    assert.ok(box.left >= -1 && box.right <= geometry.viewport + 1 && box.width > 0, "Clipped: " + JSON.stringify(box));
  }
}

async function openFromHome(device) {
  await page.goto(root);
  await entryLink("distek").waitFor({state:"visible"});
  await entryLink("cytiva").waitFor({state:"visible"});
  assert.equal(await page.locator('a[href*="water-manufacturing.html"]').count(), 0);
  await keyActivate(entryLink(device));
  await page.waitForURL(root + "/reactors/" + device);
  await field("viewport").waitFor({state:"visible"});
  await waitForProgress({min:0, max:0});
}

async function checkHomeTeaser() {
  await page.goto(root);
  const video = page.locator("#studio-teaser");
  await video.waitFor({state:"visible"});
  assert.ok(await video.evaluate(el => el.paused && el.currentTime === 0 && el.controls && !el.autoplay));
  const captions = video.locator('track[kind="captions"][srclang="en"]');
  await captions.evaluate(el => { el.track.mode = "showing"; });
  await video.focus();
  await page.keyboard.press("Space");
  await page.waitForFunction(() => {
    const film = document.querySelector("#studio-teaser");
    return !film.paused && film.currentTime > 0.2 && film.videoWidth > 0;
  });
  await video.evaluate(el => { el.currentTime = 45.5; });
  await page.waitForFunction(() => {
    const film = document.querySelector("#studio-teaser");
    const track = film.querySelector('track[srclang="en"]').track;
    return !film.seeking && film.currentTime >= 45.5 &&
      Array.from(track.activeCues || []).some(cue => /sight glass/i.test(cue.text));
  });
  await page.keyboard.press("Space");
  await page.waitForFunction(() => document.querySelector("#studio-teaser").paused);
}

async function checkIntroFilm(device) {
  const path = "/reactors/" + device;
  const media = root + "/media/intros/" + device + "-intro";
  await page.goto(root + path);
  const panel = page.locator("#process-intro");
  const video = page.locator("#intro-video");
  const transcript = page.locator("#intro-transcript");
  const chapters = page.locator("#intro-chapters button");
  await chapters.first().waitFor({state:"visible"});
  assert.ok(await panel.evaluate(el => el.open));
  const script = await (await page.request.get(media + ".json")).json();
  assert.equal(await page.locator("#intro-title").innerText(), script.title);
  assert.equal(await chapters.count(), script.scenes.length);
  assert.equal(await video.getAttribute("poster"), media.slice(root.length) + ".jpg");
  assert.ok(await video.evaluate(el => el.paused && el.controls && !el.autoplay));
  await transcript.locator("summary").click();
  assert.deepEqual(await page.locator("#intro-passages p").allTextContents(), script.scenes.map(scene => scene.narration));
  assert.deepEqual(await page.locator("#intro-sources a").evaluateAll(links => links.map(link => link.href)), script.sources.map(source => source.url));
  await transcript.locator("summary").click();
  const range = await page.request.get(media + ".mp4", {headers:{Range:"bytes=0-63"}});
  assert.equal(range.status(), 206);
  assert.equal(range.headers()["content-type"], "video/mp4");
  assert.equal((await range.body()).byteLength, 64);

  await chapters.nth(1).click();
  await page.waitForFunction(start => {
    const film = document.querySelector("#intro-video");
    return !film.paused && !film.muted && film.videoWidth > 0 && film.currentTime > start &&
      film.currentTime < start + 5 && film.textTracks[0]?.activeCues?.length > 0;
  }, script.scenes[1].startSeconds);
  await page.locator("#guide-toggle").click();
  await page.waitForFunction(() => document.querySelector("#intro-video").paused && !document.querySelector("#guide-audio").paused);
  await chapters.first().click();
  await page.waitForFunction(() => !document.querySelector("#intro-video").paused && document.querySelector("#guide-audio").paused);
  await field("play").click();
  await waitForProgress({min:1, max:15});
  assert.ok(await video.evaluate(el => el.paused));
  await chapters.last().click();
  await page.waitForFunction(() => !document.querySelector("#intro-video").paused && document.querySelector("#demo-play-text").textContent === "Play run");
  await panel.locator(":scope > summary").click();
  await page.waitForFunction(() => document.querySelector("#intro-video").paused);

  await page.goto(root + path + "/lessons");
  await panel.waitFor({state:"visible"});
  assert.ok(await panel.evaluate(el => !el.open));
  assert.equal(await video.getAttribute("src"), null);
  await panel.locator(":scope > summary").click();
  await chapters.first().waitFor({state:"visible"});
  await page.waitForFunction(() => document.querySelector("#intro-video").hasAttribute("src"));
  assert.equal(await video.getAttribute("src"), media.slice(root.length) + ".mp4");
  assert.ok(await video.evaluate(el => el.paused));
  console.log("PASS", device, "optional film, captioned chapter seek, transcript, sources, byte range and handoff with guide/run");
}

async function checkProcess(device) {
  const fedBatch = device === "distek";
  const routeText = await page.locator("main").innerText();
  assert.match(routeText, fedBatch ? /recombinant|reference protein/i : /monoclonal antibody/i);
  assert.match(routeText, fedBatch ? /fed.batch/i : /perfusion/i);
  assert.match(routeText, /synthetic|illustrative|teaching model/i);
  assert.equal(await metric("collected"), 0);
  const firstPhase = await field("phase").innerText();
  const initialVolume = await metric("vessel-volume");
  assert.ok(initialVolume >= (fedBatch ? 0.95 : 4.5) && initialVolume <= (fedBatch ? 2 : 10));
  await assertFits();
  const viewport = field("viewport");
  await tabTo(viewport);
  if (await viewport.evaluate(canvas => !!canvas.getContext("webgl"))) {
    const beforeOrbit = await viewport.screenshot();
    await page.keyboard.press("ArrowRight");
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const afterOrbit = await viewport.screenshot();
    assert.ok(!beforeOrbit.equals(afterOrbit), "The vessel image did not respond to keyboard orbit");
  }

  await keyActivate(field("play"));
  await waitForProgress({min:1, max:99});
  await keyActivate(field("play"));
  await keyActivate(field("next"));
  assert.notEqual(await field("phase").innerText(), firstPhase);
  await seekTo(75);
  assert.ok(await metric("product-in-vessel") > 0);
  const priorCollection = await metric("collected");
  if (fedBatch) assert.equal(priorCollection, 0, "Fed-batch concentrate should remain in vessel");
  else assert.ok(priorCollection > 0, "Perfusion should already have delivered antibody");

  const originalAssay = await field("assay").innerText();
  await keyActivate(field("sample"));
  const sampled = await field("assay").innerText();
  assert.notEqual(sampled, originalAssay);
  assert.match(sampled, /\d/);
  await seekTo(0);
  assert.notEqual(await field("assay").innerText(), sampled, "A later sample remained after rewinding");
  await seekTo(75);
  await keyActivate(field("sample"));
  await keyActivate(field("harvest"));
  await field("outcome").waitFor({state:"visible"});
  const earlyCollection = await metric("collected");
  assert.ok(earlyCollection > 0);
  if (fedBatch) assert.equal(await metric("product-in-vessel"), 0);
  else assert.ok(await metric("product-in-vessel") > 0);

  await keyActivate(field("restart"));
  await waitForProgress({min:0, max:0});
  assert.equal(await metric("collected"), 0);
  assert.equal(await field("outcome").isVisible(), false);
  await seekTo(95);
  await field("play").click();
  await field("outcome").waitFor({state:"visible"});
  await waitForProgress({min:100, max:100});
  assert.ok(await metric("collected") > earlyCollection, "Collection did not change with a later finish");
  if (fedBatch) assert.equal(await metric("product-in-vessel"), 0);
  else assert.ok(await metric("product-in-vessel") > 0);
  await assertFits();
  const evidence = field("sources");
  if (!(await evidence.evaluate(el => el.open))) await keyActivate(evidence.locator("summary"));
  const sourceLinks = await evidence.locator("a[href]").evaluateAll(links => links.map(link => link.href));
  assert.ok(sourceLinks.some(link => /^https:\/\//.test(link)), "Missing evidence links");
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({path:join(screenshotDir, device + ".png"), fullPage:true});
  console.log("PASS", device, "student-controlled collection and complete walkthrough", {earlyCollection, finalCollection:await metric("collected"), sourceLinks:sourceLinks.length});
}

async function checkGraphicsRecovery() {
  const canvas = await field("viewport").elementHandle();
  const loss = await canvas.evaluateHandle(el => el.getContext("webgl")?.getExtension("WEBGL_lose_context"));
  if (!(await loss.evaluate(extension => Boolean(extension)))) {
    console.log("SKIP forced graphics loss: WEBGL_lose_context unavailable");
    await loss.dispose();
    return;
  }
  try {
    await loss.evaluate(extension => extension.loseContext());
    const fallback = page.locator("#demo-viewport[data-renderer=schematic] + canvas[data-scene-fallback]");
    await fallback.waitFor({state:"visible"});
    await page.waitForFunction(() => {
      const layer = document.querySelector("canvas[data-scene-fallback]");
      if (!layer?.width || !layer.height) return false;
      const data = layer.getContext("2d").getImageData(0, 0, layer.width, layer.height).data;
      const colors = new Set();
      for (let i = 0; i < data.length && colors.size < 4; i += 4 * 31) {
        if (data[i+3]) colors.add((data[i]<<16) + (data[i+1]<<8) + data[i+2]);
      }
      return colors.size >= 4;
    });
    await tabTo(field("viewport"));
    const initialImage = await fallback.screenshot();
    await page.keyboard.press("+");
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.ok(!initialImage.equals(await fallback.screenshot()), "Schematic did not respond to keyboard zoom");
    await keyActivate(field("restart"));
    await seekTo(60);
    await keyActivate(field("sample"));
    const assay = await field("assay").innerText();
    assert.match(assay, /\d/);
    await loss.evaluate(extension => extension.restoreContext());
    await page.locator("#demo-viewport[data-renderer=webgl]").waitFor({state:"visible"});
    await page.locator("canvas[data-scene-fallback]").waitFor({state:"detached"});
    assert.ok(await canvas.evaluate(el => el === document.getElementById("demo-viewport")));
    assert.equal(await field("assay").innerText(), assay);
    await waitForProgress({min:60, max:60});
    console.log("PASS real WebGL context loss, visible painted schematic, keyboard zoom, sampling and context restoration");
  } finally {
    await loss.dispose();
  }
}

try {
  await checkHomeTeaser();
  await openFromHome("distek");
  await checkProcess("distek");
  await keyActivate(field("device-cytiva"));
  await page.waitForURL(root + "/reactors/cytiva");
  await waitForProgress({min:0, max:0});
  await assertFits();
  await page.setViewportSize({width:1440, height:900});
  await openFromHome("cytiva");
  await checkProcess("cytiva");
  await checkGraphicsRecovery();
  for (const device of ["distek", "cytiva"]) {
    await checkIntroFilm(device);
    await checkManufacturingGuide(page, root, device);
  }
  assert.deepEqual(errors, [], "Browser or HTTP errors");
  console.log("PASS native keyboard access, signed-out homepage links, routed device switch, sources and responsive layout in Chromium", browser.version());
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
