import assert from "node:assert/strict";

// Work from the displayed measurements and the student's interpretation.
const cases = {
  distek:{
    first:"trace-protein", inventory:"batch-inventory", samplePoints:[60],
    interpretation:"In the liquid inside the glass vessel",
    explanation:"working-volume", volume:"demo-vessel-volume"
  },
  cytiva:{
    first:"flow-paths", inventory:"pooled-inventory", samplePoints:[45, 65],
    interpretation:"Most cells return to the reactor. Liquid carrying antibody enters the harvest pool.",
    explanation:"mixed-pool", volume:"demo-collected-volume"
  }
};

async function openLesson(page, base, device, lesson) {
  await page.goto(base + "/reactors/" + device + "/lessons/" + lesson);
  await page.locator("#device-lessons").waitFor({state:"visible"});
}

async function mode(page, expected) {
  await page.locator('#lesson-coach[data-mode="' + expected + '"]').waitFor({state:"visible"});
}

async function recordAt(page, point, sampled = false) {
  const timeline = page.locator("#demo-progress");
  await timeline.focus();
  await timeline.press("Home");
  for (let tens = 0; tens < Math.floor(point / 10); tens++) await timeline.press("PageUp");
  for (let ones = 0; ones < point % 10; ones++) await timeline.press("ArrowRight");
  assert.equal(Number(await timeline.inputValue()), point);
  if (sampled) await page.locator("#demo-sample").click();
  await page.locator("#lesson-capture").click();
  assert.ok((await page.locator("#lesson-evidence tbody tr").last().innerText()).includes(point + "%"));
}

async function checkNovice(page, base, device) {
  const course = cases[device];
  await openLesson(page, base, device, course.first);
  await mode(page, "quiet");
  await page.locator("#lesson-answer").selectOption({label:course.interpretation});
  await page.locator("#lesson-check").click();
  await mode(page, "hint");
  const firstHint = await page.locator("#coach-hint").innerText();
  assert.ok(firstHint.trim());
  await page.locator("#lesson-check").click();
  assert.equal(await page.locator("#coach-hint").innerText(), firstHint,
    "Repeating a check on unchanged work must not count as new difficulty");
  await page.locator("#coach-ask").click();
  const nextHint = await page.locator("#coach-hint").innerText();
  assert.ok(nextHint.trim() && nextHint !== firstHint, "A request for more help should give another way forward");
  await page.locator("#coach-lead").click();
  await mode(page, "lead");

  for (const point of device === "distek" ? [50] : [45, 65]) await recordAt(page, point);
  const options = await page.locator("#lesson-answer option").allTextContents();
  await page.locator("#lesson-answer").selectOption({label:options.find((label, i) => i > 0 && label !== course.interpretation)});
  await page.locator("#lesson-check").click();
  await mode(page, "lead");
  assert.match(await page.locator("#lesson-progress").innerText(), /0 of 6/);
  await page.locator("#coach-ask").click();
  await mode(page, "hint");
  await page.locator("#lesson-answer").selectOption({label:course.interpretation});
  await page.locator("#lesson-check").click();
  assert.match(await page.locator("#lesson-progress").innerText(), /1 of 6/,
    device + " first lesson: " + await page.locator("#lesson-feedback").innerText());
  await mode(page, "lead");
  assert.match(await page.locator("#coach-message").innerText(), /what.*(test|investigat)/i);
  assert.equal(await page.locator("#coach-explain").isVisible(), false);
  await page.locator("#lesson-next").click();
  await mode(page, "lead");
  await page.reload();
  await mode(page, "lead");
  await page.locator("#lesson-check").click();
  await mode(page, "hint");
  const firstSamplingHint = await page.locator("#coach-hint").innerText();
  assert.ok(firstSamplingHint.trim());
  // Try a different observation, still without drawing a sample. A fresh
  // failed attempt should unlock more specific help without pressing Ask.
  await recordAt(page, 10);
  await page.locator("#lesson-check").click();
  assert.notEqual(await page.locator("#coach-hint").innerText(), firstSamplingHint);
  await page.locator("#lesson-select").selectOption(course.inventory);
  await mode(page, "hint");
  assert.ok((await page.locator("#coach-hint").innerText()).trim());
  console.log("PASS", device, "the guide stepped back in the next lesson and offered help again on fresh difficulty");
}

async function checkInventory(page, base, device) {
  const course = cases[device];
  await openLesson(page, base, device, course.inventory);
  await mode(page, "quiet");
  // Keep an irrelevant, unsampled row so selecting a real but unrelated
  // observation can be distinguished from defending the calculated estimate.
  await recordAt(page, 10);
  for (const point of course.samplePoints) await recordAt(page, point, true);
  const assay = await page.locator("#demo-assay").innerText();
  const sampled = assay.match(/(?:^|·)\s*(\d+(?:\.\d+)?)\s+U\/L/);
  assert.ok(sampled, "Missing actual sample reading in " + assay);
  const liters = parseFloat(await page.locator("#" + course.volume).innerText());
  const estimate = (Number(sampled[1]) * liters).toFixed(1);
  await page.locator("#lesson-answer").fill(estimate);
  await page.locator("#lesson-check").click();
  assert.match(await page.locator("#lesson-progress").innerText(), /1 of 6/);
  const form = page.locator("#coach-explain");
  await form.waitFor({state:"visible"});
  assert.notEqual(await page.locator("#lesson-coach").getAttribute("data-mode"), "lead",
    "A numerical answer alone cannot certify an explanation");
  assert.equal(await page.locator("#lesson-next").isVisible(), true,
    "Choosing to explain the calculation is optional for lesson credit");

  const evidence = page.locator("#coach-evidence");
  const meaning = page.locator("#coach-meaning");
  const submit = page.locator("#coach-explain-submit");
  const feedback = page.locator("#coach-explain-feedback");
  const target = String(course.samplePoints.length);
  await evidence.selectOption("0");
  await meaning.selectOption(course.explanation);
  await submit.click();
  assert.ok((await feedback.innerText()).trim());
  assert.ok(await form.isVisible(), "The first unsampled row cannot support this estimate");
  await evidence.selectOption(target);
  const wrong = await meaning.locator("option").evaluateAll((options, correct) =>
    options.find(option => option.value && option.value !== correct).value, course.explanation);
  await meaning.selectOption(wrong);
  await submit.click();
  assert.ok((await feedback.innerText()).trim());
  assert.ok(await form.isVisible(), "A matching measurement cannot validate an unrelated interpretation");
  await meaning.selectOption(course.explanation);
  await submit.click();
  await mode(page, "lead");
  assert.equal(await form.isVisible(), false);
  await page.reload();
  await mode(page, "lead");
  assert.equal(await form.isVisible(), false);
  await page.locator("#lesson-evidence tbody tr").last().getByRole("button").click();
  assert.match(await page.locator("#lesson-progress").innerText(), /0 of 6/);
  await page.locator("#lesson-select").selectOption(course.first);
  await mode(page, "quiet");
  console.log("PASS", device, "numeric estimate", estimate, "U needed a matching observation and interpretation to fade guidance");
}

export async function checkAdaptiveLessonCoach(browser, base) {
  const context = await browser.newContext({viewport:{width:390, height:844}});
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    for (const device of ["distek", "cytiva"]) await checkNovice(page, base, device);
    const enrolled = await page.request.post(base + "/api/water/enroll", {headers:{origin:base},
      data:{username:"evidence-coach-student", password:"test-only-password", role:"student", classCode:"lesson-students"}});
    assert.equal(enrolled.status(), 200);
    for (const device of ["distek", "cytiva"]) await checkInventory(page, base, device);
    const logout = await page.request.post(base + "/api/water/logout", {headers:{origin:base}, data:{}});
    assert.equal(logout.status(), 200);
    for (const device of ["distek", "cytiva"]) {
      await openLesson(page, base, device, cases[device].first);
      await mode(page, "lead");
    }
    console.log("PASS device and account coaching history, notebook restoration and evidence retraction");
  } finally {
    await context.close();
    assert.deepEqual(errors, [], "Unexpected browser errors during the walkthrough");
  }
}
