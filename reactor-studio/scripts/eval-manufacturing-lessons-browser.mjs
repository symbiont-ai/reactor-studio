import assert from "node:assert/strict";
import { once } from "node:events";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { startWaterServer } from "../server/water-local.mjs";
import { checkIntroLessonSupport } from "./eval-intro-lesson-support.mjs";
import { checkAdaptiveLessonCoach } from "./eval-adaptive-lesson-coach.mjs";

async function loadChromium() {
  const custom = process.env.PLAYWRIGHT_MODULE;
  if (custom) return (await import(isAbsolute(custom) ? pathToFileURL(custom).href : custom)).chromium;
  for (const name of ["playwright", "playwright-core"]) {
    try { return (await import(name)).chromium; }
    catch (error) { if (error.code !== "ERR_MODULE_NOT_FOUND") throw error; }
  }
  throw Error("Install Playwright and Chromium, or set PLAYWRIGHT_MODULE to an existing installation.");
}

const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})
});
// A supplied site runs only the anonymous student journey. Account creation
// and notebook migration fixtures run exclusively on our disposable server.
const guestSite = process.env.REACTOR_GUEST_SITE;
const server = guestSite ? null : startWaterServer({port:0, filename:":memory:", classCode:"lesson-students", logStartup:false});
if (server) await once(server, "listening");
const base = guestSite ? new URL(guestSite).origin : "http://127.0.0.1:" + server.address().port;
const page = await browser.newPage({viewport:{width:360,height:800}, reducedMotion:"reduce"});
page.setDefaultTimeout(guestSite ? 20000 : 6500);
const errors = [];
page.on("pageerror", error => errors.push(error.message));
page.on("response", res => { if (res.url().startsWith(base) && res.status() >= 400) errors.push(res.status() + " " + res.url()); });
const byId = id => page.locator("#" + id);
const url = (device, lesson) => base + "/reactors/" + device + "/lessons" +
  (lesson ? "/" + encodeURIComponent(lesson) : "");
const plans = {
  distek:"How does the amount of protein in the receiver change if I harvest at 50% or 75% of the run?",
  cytiva:"Will the 50% and 75% stops both reach 50 U in the pool? I predict only the later stop will reach the target."
};

async function seek(progress) {
  const timeline = byId("demo-progress");
  await timeline.focus();
  await timeline.press("Home");
  for (let tens = 0; tens < Math.floor(progress / 10); tens++) await timeline.press("PageUp");
  for (let units = 0; units < progress % 10; units++) await timeline.press("ArrowRight");
  assert.equal(Number(await timeline.inputValue()), progress);
}

async function checkLayout() {
  const {pageWidth, viewport, clipped} = await page.evaluate(() => ({
    pageWidth:document.documentElement.scrollWidth, viewport:innerWidth,
    clipped:[...document.querySelectorAll("main section, main input, main textarea, main details, .lesson-table-wrap, main button")]
      .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 12).map(el => el.id || el.className)
  }));
  assert.ok(pageWidth <= viewport + 1, "Horizontal overflow at " + viewport + " px: " + pageWidth + " " + clipped.join(", "));
}

async function openCatalog(device) {
  await page.goto(base + "/reactors/" + device);
  assert.equal(await byId("lesson-path-link").getAttribute("href"), "/reactors/" + device + "/lessons");
  await byId("lesson-path-link").click();
  await byId("device-lessons").waitFor({state:"visible"});
  const groups = await byId("lesson-select").locator("optgroup").evaluateAll(nodes => nodes.map(group => ({
    label:group.label, ids:[...group.querySelectorAll("option")].map(option => option.value)
  })));
  assert.deepEqual(groups.map(group => group.label), ["Novice","Intermediate","Advanced"]);
  assert.deepEqual(groups.map(group => group.ids.length), [2,2,2]);
  const ids = groups.flatMap(group => group.ids);
  assert.equal(new Set(ids).size, 6);
  const titles = new Set();
  for (const id of ids) {
    await byId("lesson-select").selectOption(id);
    assert.equal(page.url(), url(device, id));
    titles.add(await byId("lesson-title").innerText());
  }
  assert.equal(titles.size, 6, "Each lesson needs its own instruction view");
  await page.goto(url(device, ids[2]));
  await byId("lesson-title").waitFor({state:"visible"});
  assert.equal(await byId("lesson-select").inputValue(), ids[2]);
  await checkLayout();
  return ids;
}

async function checkFirstLesson(device, id) {
  await page.goto(url(device, id));
  await byId("lesson-select").waitFor({state:"visible"});
  const progress = byId("lesson-progress");
  const initial = await progress.innerText();
  const select = byId("lesson-answer");
  const correct = device === "distek" ? "In the liquid inside the glass vessel" :
    "Most cells return to the reactor. Liquid carrying antibody enters the harvest pool.";
  await select.selectOption({label:correct});
  await byId("lesson-check").click();
  assert.ok((await byId("lesson-feedback").innerText()).trim(), "Missing-evidence feedback");
  assert.equal(await progress.innerText(), initial, "A correct guess alone must not complete the lesson");
  await byId("coach-ask").click();
  assert.equal(await byId("coach-hint").isVisible(), true);
  await byId("lesson-workbench").click();
  for (const point of device === "distek" ? [50] : [40,65]) {
    await seek(point);
    await byId("lesson-capture").click();
    assert.match(await byId("lesson-evidence").innerText(), new RegExp(point + "%"));
  }
  await byId("lesson-return").click();
  const options = await select.locator("option").evaluateAll(nodes => nodes.map(el => ({text:el.text, value:el.value})));
  const wrong = options.find(opt => opt.value && opt.text !== correct);
  assert.ok(wrong);
  await select.selectOption(wrong.value);
  await byId("lesson-check").click();
  assert.equal(await progress.innerText(), initial, "Wrong answer must remain retryable");
  await select.selectOption({label:correct});
  await byId("lesson-check").click();
  await byId("lesson-next").waitFor({state:"visible"});
  assert.notEqual(await progress.innerText(), initial);
  const evidence = await byId("lesson-evidence").innerText();
  await page.reload();
  await byId("lesson-next").waitFor({state:"visible"});
  assert.equal(await byId("lesson-evidence").innerText(), evidence, "Evidence should survive reload");
  const completed = await progress.innerText();
  await byId("lesson-next").click();
  assert.notEqual(await byId("lesson-select").inputValue(), id);
  return completed;
}

async function capture(point, {sample = false, close = false} = {}) {
  await seek(point);
  if (close) await byId("demo-harvest").click();
  if (sample) await byId("demo-sample").click();
  const assay = await byId("demo-assay").innerText();
  const reading = assay.match(/(?:^|·)\s*(\d+(?:\.\d+)?)\s+U\/L/);
  await byId("lesson-capture").click();
  const metric = async id => parseFloat(await byId(id).innerText());
  return {
    assay, concentration:reading ? Number(reading[1]) : null,
    vesselL:await metric("demo-vessel-volume"), poolL:await metric("demo-collected-volume"),
    vesselU:await metric("demo-product-in-vessel"), poolU:await metric("demo-collected")
  };
}

async function completeMiddleLessons(device, ids) {
  const glass = device === "distek";
  // Each activity obtains its answer from the rendered controls or a physical interpretation.
  // These workflows deliberately do not import the curriculum's answer keys or model frames.
  const activities = [
    async () => {
      const early = await capture(8, {sample:true});
      assert.match(early.assay, glass ? /below/i : /empty/i);
      const late = await capture(60, {sample:true});
      assert.ok(late.concentration > 0);
      return glass ? "The first sample was below the reporting limit. The later sample was measurable."
        : "The empty bag provided no specimen. The later result describes the liquid collected in the bag.";
    },
    async () => {
      await seek(42);
      await byId("demo-sample").click();
      await capture(43);
      const trialCount = await byId("lesson-evidence").locator("tbody tr").count();
      await byId("lesson-capture").click();
      assert.equal(await byId("lesson-evidence").locator("tbody tr").count(), trialCount, "A duplicate capture created another observation");
      const sampleColumn = (await byId("lesson-evidence").locator("thead th").allTextContents()).indexOf("Sample");
      assert.ok(sampleColumn >= 0);
      const entry = byId("lesson-evidence").locator("tbody tr").last();
      assert.doesNotMatch(await entry.locator("td").nth(sampleColumn).innerText(), /\d(?:\.\d+)?\s*U\/L/i,
        "A sample from the earlier cursor was attached to the new observation");
      if (!glass) await capture(45, {sample:true});
      const later = await capture(65, {sample:true});
      assert.ok(later.concentration > 0);
      return later.concentration * (glass ? later.vesselL : later.poolL);
    },
    async () => {
      const before = await capture(65);
      const after = await capture(65, {close:true});
      if (glass) {
        assert.equal(after.poolU, before.vesselU);
        return "Receiver protein increased by the amount that left the glass vessel.";
      }
      assert.ok(after.poolU > 0 && after.vesselU > 0);
      return 100 * after.poolU / (after.poolU + after.vesselU);
    },
    async () => {
      const first = await capture(glass ? 84 : 45, {sample:true});
      const second = await capture(glass ? 95 : 65, {sample:true});
      if (glass) {
        assert.equal(first.vesselL, second.vesselL);
        assert.ok(second.concentration - first.concentration >= 1);
        return "The same liquid level can accompany different protein inventories.";
      }
      return (second.poolU - first.poolU) / (second.poolL - first.poolL);
    }
  ];
  for (const [i, perform] of activities.entries()) {
    await page.goto(url(device, ids[i + 1]));
    await byId("lesson-title").waitFor({state:"visible"});
    assert.equal(await byId("lesson-evidence").locator("tbody tr").count(), 0, "Prior lesson evidence leaked");
    const initial = await byId("lesson-progress").innerText();
    const answer = await perform();
    if (typeof answer === "number") await byId("lesson-answer").fill(answer.toFixed(1));
    else await byId("lesson-answer").selectOption({label:answer});
    await byId("lesson-check").click();
    assert.notEqual(await byId("lesson-progress").innerText(), initial,
      device + "/" + ids[i + 1] + ": " + await byId("lesson-feedback").innerText());
  }
}

async function recordTransfer(device, stop) {
  await byId("demo-restart").click();
  await seek(stop);
  if (device === "distek") {
    await byId("demo-sample").click();
    await byId("lesson-capture").click();
  }
  await byId("demo-harvest").click();
  if (device === "cytiva") await byId("demo-sample").click();
  await byId("lesson-capture").click();
  return parseFloat(await byId("demo-collected").innerText());
}

async function expectClaimRejected(initial, reason) {
  await byId("lesson-check").click();
  assert.equal(await byId("lesson-progress").innerText(), initial, reason);
  assert.equal(await byId("lesson-extension").isVisible(), false, reason);
  assert.equal(await byId("claim-explanation").isVisible(), false, reason);
  assert.ok((await byId("lesson-feedback").innerText()).trim(), "Missing retry feedback: " + reason);
  assert.doesNotMatch(await byId("coach-message").innerText(), /your explanation fits/i, reason);
}

async function checkCapstone(device, id, {predicted = device === "distek" ? "more" : "late", expectedCompleted = 6} = {}) {
  await page.goto(url(device, id));
  await byId("lesson-plan").waitFor({state:"visible"});
  const initial = await byId("lesson-progress").innerText();
  const before = await byId("lesson-evidence").innerText();
  if (await byId("lesson-capture").isEnabled()) await byId("lesson-capture").click();
  assert.equal(await byId("lesson-evidence").innerText(), before, "Collecting capstone evidence needs a prior prediction");
  const cytiva = device === "cytiva";
  const planText = cytiva && predicted === "both" ? "I predict both the 50% and 75% stops will reach my target of 50 U." : plans[device];
  await byId("lesson-plan").fill(planText);
  await byId("lesson-plan").press("Tab");
  assert.equal(await byId("claim-target").isVisible(), cytiva);
  assert.equal(await byId("claim-stop").isVisible(), cytiva);
  assert.equal(await byId("lesson-note").isVisible(), cytiva, "Distek conclusions must use the graded claim fields");
  if (cytiva) await byId("claim-target").fill("50");
  await seek(50);
  await byId("demo-harvest").click();
  await byId("demo-sample").click();
  if (await byId("lesson-capture").isEnabled()) await byId("lesson-capture").click();
  assert.equal(await byId("lesson-evidence").innerText(), before, "The student has not predicted the outcome");
  await byId("claim-predicted").selectOption(predicted);
  if (Number(await byId("demo-progress").inputValue()) === 50) {
    if (await byId("lesson-capture").isEnabled()) await byId("lesson-capture").click();
    assert.equal(await byId("lesson-evidence").innerText(), before, "A run observed before the prediction cannot be claimed afterwards");
  }
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-plan").inputValue(), planText);
  assert.equal(await byId("claim-predicted").inputValue(), predicted);
  if (cytiva) assert.equal(await byId("claim-target").inputValue(), "50");

  await byId("lesson-workbench").click();
  const earlyU = await recordTransfer(device, 50);
  assert.equal(await byId("lesson-plan").isEditable(), false);
  assert.equal(await byId("claim-predicted").isEditable(), false);
  if (cytiva) assert.equal(await byId("claim-target").isEditable(), false);
  await byId("lesson-answer").fill("0");
  await expectClaimRejected(initial, "One run cannot complete a comparison");
  const lateU = await recordTransfer(device, 75);
  assert.ok(lateU > earlyU);
  await byId("lesson-answer").fill((lateU - earlyU).toFixed(1));
  if (cytiva) {
    assert.ok(earlyU < 50 && lateU >= 50, "The two stops straddle the target");
    await byId("lesson-note").fill("I guessed.");
  }
  await expectClaimRejected(initial, "A correct difference alone earned credit");
  if (cytiva) await byId("lesson-note").fill("");

  const outcome = cytiva ? "late" : "more";
  const verdict = predicted === outcome ? "supports" : "contradicts";
  await byId("claim-observed").selectOption(outcome);
  await byId("claim-verdict").selectOption(verdict);
  await byId("claim-earlyU").fill(String(earlyU));
  await expectClaimRejected(initial, "A citation from only one run earned credit");
  await byId("claim-lateU").fill(String(lateU));
  if (cytiva) {
    await expectClaimRejected(initial, "A stop was never chosen");
    await byId("claim-stop").selectOption("early");
    await expectClaimRejected(initial, "The chosen stop missed the target and the other stop met it");
    await byId("claim-stop").selectOption("late");
  }
  await byId("claim-earlyU").fill(String(lateU));
  await byId("claim-lateU").fill(String(earlyU));
  await expectClaimRejected(initial, "Swapped receiver inventories earned credit");
  await byId("claim-earlyU").fill(String(earlyU));
  await byId("claim-lateU").fill(String(lateU));
  const wrongOutcome = cytiva ? "both" : "less";
  await byId("claim-observed").selectOption(wrongOutcome);
  await byId("claim-verdict").selectOption(predicted === wrongOutcome ? "supports" : "contradicts");
  await expectClaimRejected(initial, "A conclusion that reverses the measurements earned credit");
  await byId("claim-observed").selectOption(outcome);
  await byId("claim-verdict").selectOption(verdict === "supports" ? "contradicts" : "supports");
  await expectClaimRejected(initial, "A verdict inconsistent with the original prediction earned credit");
  const rejectedFeedback = await byId("lesson-feedback").innerText();
  await byId("claim-verdict").selectOption(verdict);
  await byId("lesson-check").click();
  const completed = await byId("lesson-progress").innerText();
  assert.ok(completed.startsWith(expectedCompleted + " of 6 lessons completed"), await byId("lesson-feedback").innerText());
  assert.equal(await byId("lesson-extension").isVisible(), true);
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-progress").innerText(), completed, "Credit must survive reload");
  assert.equal(await byId("claim-earlyU").inputValue(), String(earlyU));
  assert.equal(await byId("claim-lateU").inputValue(), String(lateU));
  assert.equal(await byId("claim-predicted").inputValue(), predicted);
  assert.equal(await byId("claim-observed").inputValue(), outcome);
  assert.equal(await byId("claim-verdict").inputValue(), verdict);
  if (cytiva) assert.equal(await byId("claim-stop").inputValue(), "late");
  assert.equal(await byId("lesson-extension").isVisible(), true);
  const explanation = await byId("claim-explanation").innerText();
  for (const value of [earlyU, lateU, "50%", "75%"]) assert.ok(explanation.includes(String(value)), explanation);
  console.log("PASS capstone", {device, earlyU, lateU, predicted, outcome, verdict, rejectedAt:initial, rejectedFeedback, completed});

  // A previously valid conclusion becomes invalid as soon as a supporting field changes.
  await byId("claim-observed").selectOption(cytiva ? "both" : "less");
  assert.equal(await byId("lesson-progress").innerText(), initial);
  assert.equal(await byId("lesson-extension").isVisible(), false);
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-progress").innerText(), initial);
  await byId("claim-observed").selectOption(outcome);
  await byId("lesson-check").click();
  assert.equal(await byId("lesson-progress").innerText(), completed);
  await checkLayout();
}

// Use genuine captures, then reproduce the previous schema in a disposable local browser.
async function checkLegacyCapstone(device, lessonId) {
  const cytiva = device === "cytiva";
  const oldNote = cytiva ? "I guessed." : "The earlier transfer collected more than the later one. This contradicts my prediction.";
  const oldEvidence = await page.evaluate(({device, lessonId, oldNote}) => {
    const key = Object.keys(localStorage).find(name => name.startsWith("reactor-lessons/v1/") &&
      !name.startsWith("reactor-lessons/v1/guest/") && name.endsWith("/" + device + "/" + lessonId));
    const {answer, plan, evidence} = JSON.parse(localStorage.getItem(key));
    const later = evidence.filter(row => row.harvested).at(-1);
    const previousProof = {row:JSON.stringify([later.runId, later.progress, true]), choice:"more"};
    const coaching = {proof:previousProof, depth:0, at:Date.now(), paused:true};
    localStorage.setItem(key, JSON.stringify({answer, note:oldNote, plan, evidence, completed:true, coaching}));
    return evidence.filter(row => row.harvested).map(row => row.collectedU.toFixed(1));
  }, {device, lessonId, oldNote});
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  const initial = await byId("lesson-progress").innerText();
  assert.match(initial, /^0 of 6/, "Old credit was retained despite an unverified prediction and conclusion");
  assert.equal(await byId("lesson-extension").isVisible(), false);
  assert.equal(await byId("claim-explanation").isVisible(), false);
  assert.ok((await byId("lesson-plan").inputValue()).trim());
  if (cytiva) {
    assert.equal(await byId("lesson-note").inputValue(), oldNote);
    await byId("claim-target").fill("50");
  } else {
    assert.equal(await byId("lesson-note").isVisible(), false);
    assert.equal(await byId("lesson-prior-note").isVisible(), true);
    await byId("lesson-prior-note").locator("summary").click();
    assert.equal(await byId("lesson-prior-note-text").innerText(), oldNote);
  }
  const rows = byId("lesson-evidence").locator("tbody tr");
  const priorCount = cytiva ? 2 : 4;
  assert.equal(await rows.count(), priorCount);
  for (const text of await rows.allTextContents()) assert.match(text, /prior plan/i);
  const actual = cytiva ? "late" : "more";
  await byId("claim-predicted").selectOption(actual);
  await byId("claim-earlyU").fill(oldEvidence[0]);
  await byId("claim-lateU").fill(oldEvidence[1]);
  if (cytiva) await byId("claim-stop").selectOption("late");
  await byId("claim-observed").selectOption(actual);
  await byId("claim-verdict").selectOption("supports");
  await expectClaimRejected(initial, "The old observations cannot validate a new prediction");
  await recordTransfer(device, 50);
  await expectClaimRejected(initial, "One new stop and one archived stop cannot validate a fresh prediction");
  await recordTransfer(device, 75);
  await byId("lesson-check").click();
  assert.equal(await byId("lesson-extension").isVisible(), true);
  assert.match(await byId("lesson-progress").innerText(), /^1 of 6/);
  assert.equal(await rows.count(), 2 * priorCount);
  console.log("PASS", device, "archived observations and original note preserved; only two fresh trials earned credit");
}

async function checkOldBookmarks() {
  const oldPage = base + "/water-manufacturing.html";
  const bookmark = oldPage + "?device=distek&view=lessons&lesson=trace-protein";
  for (const [old, expected] of [
    [oldPage + "?device=cytiva", base + "/reactors/cytiva"],
    [oldPage + "?device=cytiva&view=lessons", url("cytiva")],
    [bookmark, url("distek", "trace-protein")]
  ]) {
    const redirect = await page.request.get(old, {maxRedirects:0});
    assert.equal(redirect.status(), 308);
    assert.equal(new URL(redirect.headers().location, base).href, expected);
  }
  await page.goto(bookmark + "#demo-bench");
  await byId("device-lessons").waitFor({state:"visible"});
  assert.equal(page.url(), url("distek", "trace-protein") + "#demo-bench");
  await page.reload();
  await byId("device-lessons").waitFor({state:"visible"});
  assert.equal(await byId("lesson-select").inputValue(), "trace-protein");
  assert.equal(await byId("lesson-title").innerText(), "Trace the reference protein");
  assert.match(await byId("vessel-heading").innerText(), /Distek/);
  assert.equal(await page.locator('a[href*="water-manufacturing.html"]').count(), 0);
  console.log("PASS old demo and course bookmarks redirect; the bookmarked lesson, workbench anchor and refresh use the new address");
}

async function checkLocalAccounts(paths) {
  const accountResponse = await page.request.post(base + "/api/water/enroll", {
    headers:{origin:base}, data:{username:"lesson-student",password:"test-only-password",role:"student",classCode:"lesson-students"}
  });
  assert.equal(accountResponse.status(), 200, await accountResponse.text());
  await page.goto(url("cytiva", paths.cytiva[5]));
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-plan").inputValue(), "");
  assert.match(await byId("lesson-progress").innerText(), /0 of 6 lessons completed/);
  await checkCapstone("cytiva", paths.cytiva[5], {predicted:"both",expectedCompleted:1});
  await checkLegacyCapstone("cytiva", paths.cytiva[5]);
  await checkCapstone("distek", paths.distek[5], {predicted:"less",expectedCompleted:1});
  await checkLegacyCapstone("distek", paths.distek[5]);
  const logout = await page.request.post(base + "/api/water/logout", {headers:{origin:base},data:{}});
  assert.equal(logout.status(), 200);
  for (const device of ["distek", "cytiva"]) {
    await page.goto(url(device, paths[device][5]));
    await byId("lesson-plan").waitFor({state:"visible"});
    assert.equal(await byId("lesson-plan").inputValue(), plans[device], "Original guest plan survived account switch");
    assert.match(await byId("lesson-progress").innerText(), /6 of 6 lessons completed/);
  }
}

try {
  if (server) {
    await checkAdaptiveLessonCoach(browser, base);
    await checkIntroLessonSupport(browser, base);
  }
  await checkOldBookmarks();
  const paths = {};
  for (const device of ["distek","cytiva"]) {
    paths[device] = await openCatalog(device);
    await checkFirstLesson(device, paths[device][0]);
    await completeMiddleLessons(device, paths[device]);
    await checkCapstone(device, paths[device][5]);
    if (device === "distek") {
      await page.setViewportSize({width:1440,height:900});
      if (guestSite) {
        const remove = byId("lesson-evidence").getByRole("button", {name:/remove observation/i});
        while (await remove.count()) await remove.last().click();
        assert.match(await byId("lesson-progress").innerText(), /^5 of 6/);
        assert.equal(await byId("lesson-extension").isVisible(), false);
        for (const field of ["lesson-plan","lesson-answer","claim-earlyU","claim-lateU"]) await byId(field).fill("");
        for (const field of ["claim-predicted","claim-observed","claim-verdict"]) await byId(field).selectOption("");
        await checkCapstone(device, paths[device][5], {predicted:"less"});
      }
    }
    console.log("PASS", device, "all six lessons completed with learner controls, saved drafts, measured samples and paired-run capstone");
  }
  for (const device of ["distek","cytiva"]) {
    await page.goto(url(device, paths[device][5]));
    await byId("lesson-plan").waitFor({state:"visible"});
    assert.equal(await byId("lesson-plan").inputValue(), plans[device], "Each device retains a separate investigation");
    await byId("lesson-demo-link").click();
    assert.equal(page.url(), base + "/reactors/" + device);
    await byId("lesson-path-link").waitFor({state:"visible"});
  }
  if (server) await checkLocalAccounts(paths);
  assert.deepEqual(errors, [], "No missing assets or browser exceptions");
  console.log("PASS lesson navigation, card layout, direct links and saved investigations at", base);
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
