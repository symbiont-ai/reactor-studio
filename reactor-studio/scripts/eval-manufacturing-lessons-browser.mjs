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
const server = startWaterServer({port:0, filename:":memory:", classCode:"lesson-students", logStartup:false});
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const page = await browser.newPage({viewport:{width:360,height:800}, reducedMotion:"reduce"});
page.setDefaultTimeout(6500);
const errors = [];
page.on("pageerror", error => errors.push(error.message));
page.on("response", res => { if (res.url().startsWith(base) && res.status() >= 400) errors.push(res.status() + " " + res.url()); });
const byId = id => page.locator("#" + id);
const url = (device, lesson) => base + "/reactors/" + device + "/lessons" +
  (lesson ? "/" + encodeURIComponent(lesson) : "");
const plans = {
  distek:"How will the protein collected change if I harvest at 50% or 75% of the run? I predict more collected units at the later stop.",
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

async function checkCapstone(device, id, {predicted = "late", expectedCompleted = 6} = {}) {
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
  if (cytiva) {
    await byId("claim-target").fill("50");
    await seek(50);
    await byId("demo-harvest").click();
    await byId("demo-sample").click();
    if (await byId("lesson-capture").isEnabled()) await byId("lesson-capture").click();
    assert.equal(await byId("lesson-evidence").innerText(), before, "A target without a prediction cannot start capturing evidence");
    await byId("claim-predicted").selectOption(predicted);
    if (Number(await byId("demo-progress").inputValue()) === 50) {
      if (await byId("lesson-capture").isEnabled()) await byId("lesson-capture").click();
      assert.equal(await byId("lesson-evidence").innerText(), before, "A closed run observed before the prediction cannot be submitted afterwards");
    }
  }
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-plan").inputValue(), planText, "Plan must survive reload");
  if (cytiva) {
    assert.equal(await byId("claim-target").inputValue(), "50");
    assert.equal(await byId("claim-predicted").inputValue(), predicted);
  }
  const observed = [];
  await byId("lesson-workbench").click();
  for (const stop of [50,75]) {
    await byId("demo-restart").click();
    await seek(stop);
    if (device === "distek") {
      await byId("demo-sample").click();
      await byId("lesson-capture").click();
    }
    await byId("demo-harvest").click();
    if (device === "cytiva") await byId("demo-sample").click();
    await byId("lesson-capture").click();
    observed.push(parseFloat(await byId("demo-collected").innerText()));
    if (stop === 50) {
      if (cytiva) {
        assert.equal(await byId("claim-target").isEditable(), false);
        assert.equal(await byId("claim-predicted").isEditable(), false);
      }
      await byId("lesson-answer").fill("0");
      await byId("lesson-note").fill("One run alone does not yet let me compare my two stop points.");
      await byId("lesson-check").click();
      assert.equal(await byId("lesson-progress").innerText(), initial, "One trial cannot complete a paired investigation");
    }
  }
  assert.ok(observed[1] > observed[0]);
  await byId("lesson-answer").fill((observed[1] - observed[0]).toFixed(1));
  if (cytiva) {
    assert.ok(observed[0] < 50 && observed[1] >= 50, "These two runs should fall on opposite sides of the target");
    const reject = async reason => {
      await byId("lesson-check").click();
      assert.equal(await byId("lesson-progress").innerText(), initial, reason);
      assert.equal(await byId("lesson-extension").isVisible(), false, reason);
      assert.ok((await byId("lesson-feedback").innerText()).trim(), "Missing actionable retry feedback: " + reason);
    };
    await byId("lesson-note").fill("I guessed.");
    await reject("A correct difference and an unsupported note received credit");
    await byId("lesson-note").fill("");
    const verdict = predicted === "late" ? "supports" : "contradicts";
    await byId("claim-observed").selectOption("late");
    await byId("claim-verdict").selectOption(verdict);
    await byId("claim-earlyU").fill(String(observed[0]));
    await byId("claim-lateU").fill(String(observed[1]));
    await reject("A stop was never chosen");
    await byId("claim-stop").selectOption("early");
    await reject("The chosen stop missed the target and the other stop met it");
    await byId("claim-stop").selectOption("late");
    await byId("claim-earlyU").fill(String(observed[1]));
    await byId("claim-lateU").fill(String(observed[0]));
    await reject("Swapped receiver inventories received credit");
    await byId("claim-earlyU").fill(String(observed[0]));
    await byId("claim-lateU").fill(String(observed[1]));
    await byId("claim-observed").selectOption("both");
    await reject("The reported outcome disagreed with the two recorded amounts");
    await byId("claim-observed").selectOption("late");
    await byId("claim-verdict").selectOption(verdict === "supports" ? "contradicts" : "supports");
    await reject("A verdict inconsistent with the original prediction received credit");
    await byId("claim-verdict").selectOption(verdict);
  } else {
    await byId("lesson-note").fill("The 50% run collected " + observed[0] + " U and the 75% run collected " +
      observed[1] + " U. My prediction held. I kept the simulated reactor and product measurements the same and varied the stop point.");
  }
  await byId("lesson-check").click();
  const completed = await byId("lesson-progress").innerText();
  assert.notEqual(completed, initial, await byId("lesson-feedback").innerText());
  assert.ok(completed.includes(expectedCompleted + " of 6 lessons completed"), completed);
  if (!cytiva) {
    assert.equal(await byId("lesson-extension").isVisible(), false, "The follow-up investigation waits for an explanation");
    const captures = byId("lesson-evidence").locator("tbody tr");
    await byId("coach-evidence").selectOption(String(await captures.count() - 1));
    await byId("coach-meaning").selectOption("more");
    await byId("coach-explain-submit").click();
  }
  assert.equal(await byId("lesson-extension").isVisible(), true);
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-progress").innerText(), completed, "Capstone completion should survive reload");
  if (cytiva) {
    assert.equal(await byId("claim-stop").inputValue(), "late");
    assert.equal(await byId("claim-earlyU").inputValue(), String(observed[0]));
    assert.equal(await byId("claim-lateU").inputValue(), String(observed[1]));
    assert.equal(await byId("claim-predicted").inputValue(), predicted);
    assert.equal(await byId("claim-observed").inputValue(), "late");
    assert.equal(await byId("claim-verdict").inputValue(), predicted === "late" ? "supports" : "contradicts");
    assert.equal(await byId("lesson-extension").isVisible(), true);
    const explanation = await byId("claim-explanation").innerText();
    for (const amount of observed) assert.ok(explanation.includes(String(amount)), explanation);
    console.log("PASS Cytiva decision using actual captures", {earlyU:observed[0], lateU:observed[1], targetU:50, predicted,
      explanation:await byId("claim-verdict").inputValue()});
  }
  await checkLayout();
  return completed;
}

async function checkLegacyCapstone(lessonId) {
  // Recreate the old notebook from genuine captured observations in this suite's isolated account.
  const oldEvidence = await page.evaluate(id => {
    const key = Object.keys(localStorage).find(name => name.startsWith("reactor-lessons/v1/") &&
      !name.startsWith("reactor-lessons/v1/guest/") && name.endsWith("/cytiva/" + id));
    const {answer, plan, evidence} = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({answer, note:"I guessed.", plan, evidence, completed:true}));
    return evidence.map(row => row.collectedU.toFixed(1));
  }, lessonId);
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.match(await byId("lesson-progress").innerText(), /0 of 6 lessons completed/);
  assert.equal(await byId("lesson-extension").isVisible(), false);
  assert.equal(await byId("lesson-note").inputValue(), "I guessed.");
  assert.ok((await byId("lesson-plan").inputValue()).includes("50 U"));
  const rows = byId("lesson-evidence").locator("tbody tr");
  assert.equal(await rows.count(), 2);
  for (const text of await rows.allTextContents()) assert.match(text, /prior plan/i);
  await byId("claim-target").fill("50");
  await byId("claim-predicted").selectOption("late");
  await byId("claim-earlyU").fill(oldEvidence[0]);
  await byId("claim-lateU").fill(oldEvidence[1]);
  await byId("claim-stop").selectOption("late");
  await byId("claim-observed").selectOption("late");
  await byId("claim-verdict").selectOption("supports");
  await byId("lesson-check").click();
  assert.equal(await byId("lesson-extension").isVisible(), false, "Prior evidence cannot retroactively validate a new prediction");
  assert.match(await byId("lesson-progress").innerText(), /0 of 6 lessons completed/);
  for (const stop of [50,75]) {
    await byId("demo-restart").click();
    await capture(stop, {sample:true, close:true});
    await byId("lesson-check").click();
    assert.equal(await byId("lesson-extension").isVisible(), stop === 75,
      "Only two fresh, sampled runs may validate the new plan");
  }
  assert.match(await byId("lesson-progress").innerText(), /1 of 6 lessons completed/);
  assert.equal(await rows.count(), 4, "The new comparison should coexist with the original two captures");
  console.log("PASS legacy capstone retained both original captures, plan and note; two fresh trials earned credit");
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

try {
  await checkAdaptiveLessonCoach(browser, base);
  await checkIntroLessonSupport(browser, base);
  await checkOldBookmarks();
  const paths = {};
  for (const device of ["distek","cytiva"]) {
    paths[device] = await openCatalog(device);
    await checkFirstLesson(device, paths[device][0]);
    await completeMiddleLessons(device, paths[device]);
    await checkCapstone(device, paths[device][5]);
    if (device === "distek") await page.setViewportSize({width:1440,height:900});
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
  const accountResponse = await page.request.post(base + "/api/water/enroll", {
    headers:{origin:base}, data:{username:"lesson-student",password:"test-only-password",role:"student",classCode:"lesson-students"}
  });
  assert.equal(accountResponse.status(), 200, await accountResponse.text());
  await page.goto(url("cytiva", paths.cytiva[5]));
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-plan").inputValue(), "");
  assert.match(await byId("lesson-progress").innerText(), /0 of 6 lessons completed/);
  await checkCapstone("cytiva", paths.cytiva[5], {predicted:"both",expectedCompleted:1});
  await checkLegacyCapstone(paths.cytiva[5]);
  const logout = await page.request.post(base + "/api/water/logout", {headers:{origin:base},data:{}});
  assert.equal(logout.status(), 200);
  await page.reload();
  await byId("lesson-plan").waitFor({state:"visible"});
  assert.equal(await byId("lesson-plan").inputValue(), plans.cytiva, "Original guest plan survived account switch");
  assert.match(await byId("lesson-progress").innerText(), /6 of 6 lessons completed/);
  assert.deepEqual(errors, [], "No missing assets or browser exceptions");
  console.log("PASS device- and account-isolated investigations, demo navigation, mobile/desktop layout and direct links");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
