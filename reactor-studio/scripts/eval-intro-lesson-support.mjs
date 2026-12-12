import assert from "node:assert/strict";

// These choices reflect what the student learned in each film. Keep the
// expected answers independent of the guide's own scoring function.
const cases = {
  distek:{
    first:"trace-protein", ids:["reference","product"],
    correct:["compare","sample"], wrong:["feed","temperature"],
    lessonAnswer:"In the liquid inside the glass vessel"
  },
  cytiva:{
    first:"flow-paths", ids:["return","exchange"],
    correct:["reactor","replacement"], wrong:["harvest","settling"],
    lessonAnswer:"Most cells return to the reactor. Liquid carrying antibody enters the harvest pool."
  }
};

async function openForm(page) {
  const panel = page.locator("#process-intro");
  if (!await panel.evaluate(el => el.open)) await panel.locator(":scope > summary").click();
  if (await page.locator("#intro-check-form").isVisible()) return;
  if (await page.locator("#intro-check-retry").isVisible()) {
    await page.locator("#intro-check-retry").click();
  } else {
    await page.locator("#intro-check-open").click();
    if (!await page.locator("#intro-check-form").isVisible()) await page.locator("#intro-check-retry").click();
  }
  await page.locator("#intro-check-form").waitFor({state:"visible"});
}

async function answer(page, fixture, choices) {
  for (const [index, choice] of choices.entries()) {
    await page.locator('#intro-check-form fieldset[data-question="' + fixture.ids[index] + '"] input[value="' + choice + '"]').check();
  }
  await page.locator("#intro-check-submit").click();
  await page.locator("#intro-check-feedback").waitFor({state:"visible"});
  assert.ok((await page.locator("#intro-check-feedback").innerText()).trim());
}

async function expectHelp(page, mode, concept) {
  await page.locator("#device-lessons").waitFor({state:"visible"});
  const guide = page.locator("#lesson-guide");
  if (mode === "standard") {
    assert.equal(await guide.isVisible(), false);
    assert.equal(await page.locator("#lesson-steps").isVisible(), true);
    return;
  }
  await page.locator('#lesson-guide[data-mode="' + mode + '"]').waitFor({state:"visible"});
  if (concept) {
    await page.locator('#lesson-guide-prompt[data-concept="' + concept + '"]').waitFor({state:"visible"});
    assert.ok((await page.locator("#lesson-guide-cue").innerText()).trim());
    assert.ok((await page.locator("#lesson-guide-action").innerText()).trim());
  }
}

async function finishFilm(page, muted) {
  assert.equal(await page.locator("#intro-check-form").isVisible(), false);
  await page.locator("#intro-chapters button").last().click();
  await page.waitForFunction(() => {
    const v = document.querySelector("#intro-video");
    return Number.isFinite(v.duration) && !v.paused && v.readyState >= 2;
  });
  // Compress the playback time but let the browser generate its own ended event.
  await page.locator("#intro-video").evaluate((v, muted) => {
    v.muted = muted;
    v.currentTime = v.duration - 0.4;
  }, muted);
  await page.locator("#intro-check-form").waitFor({state:"visible"});
  assert.equal(await page.locator("#intro-video").evaluate(v => v.ended), true);
  assert.equal(await page.locator("#intro-check-form fieldset").count(), 2);
  if (muted) {
    assert.equal(await page.locator("#intro-check-audio").evaluate(a => a.paused && !a.hasAttribute("src")), true);
    await page.locator("#intro-check-listen").click();
  }
  await page.waitForFunction(() => {
    const audio = document.querySelector("#intro-check-audio");
    return !audio.paused && audio.currentTime > 0 && document.querySelector("#guide-audio").paused;
  });
  await page.locator("#intro-check-listen").click();
  assert.equal(await page.locator("#intro-check-audio").evaluate(a => a.paused), true);
}

async function followFirstLesson(page, selector, expectedPath) {
  await page.locator(selector).click();
  await page.waitForURL(url => url.pathname === expectedPath);
  await page.locator("#device-lessons").waitFor({state:"visible"});
}

async function checkStorageBlockedHandoff(page, base) {
  // Some privacy modes expose both Storage objects but reject every write.
  await page.addInitScript(() => {
    Storage.prototype.setItem = function () { throw new DOMException("Storage blocked", "SecurityError"); };
    Storage.prototype.getItem = function () { return null; };
  });
  await page.goto(base + "/reactors/cytiva");
  await openForm(page);
  await answer(page, cases.cytiva, ["reactor", "unsure"]);
  await followFirstLesson(page, "#intro-check-continue", "/reactors/cytiva/lessons/flow-paths");
  await expectHelp(page, "focused", "exchange");
  await page.reload();
  await expectHelp(page, "focused", "exchange");
  await page.goto(base + "/reactors/distek/lessons/trace-protein");
  await expectHelp(page, "standard");
  console.log("PASS storage-blocked same-tab handoff keeps the student's targeted help on the selected device");
}

async function exerciseDevice(page, base, device) {
  const fixture = cases[device];
  const route = "/reactors/" + device;
  const first = route + "/lessons/" + fixture.first;
  await page.goto(base + route);
  await finishFilm(page, device === "cytiva");
  await followFirstLesson(page, "#intro-check-skip", first);
  await expectHelp(page, "standard");

  await page.goto(base + route);
  await page.locator("#intro-transcript summary").click();
  assert.equal(await page.locator("#intro-passages p").count(), 4);
  await openForm(page);
  assert.equal(await page.locator("#intro-video").evaluate(v => v.paused), true);
  assert.equal(await page.locator("#intro-check-audio").evaluate(a => a.paused), true);
  await page.locator("#intro-check-submit").click();
  assert.equal(await page.locator("#intro-check-form").isVisible(), true);
  assert.equal(await page.locator("#intro-check-feedback").isVisible(), false);
  await answer(page, fixture, fixture.correct);
  await followFirstLesson(page, "#intro-check-continue", first);
  await expectHelp(page, "independent");
  assert.equal(await page.locator("#lesson-steps").isVisible(), false);
  await page.locator("#lesson-instructions-toggle").click();
  assert.equal(await page.locator("#lesson-steps").isVisible(), true);
  await page.reload();
  await expectHelp(page, "independent");
  assert.match(await page.locator("#lesson-progress").innerText(), /0 of 6/);

  // A strong intro response cannot satisfy even the first assessed investigation.
  await page.locator("#lesson-answer").selectOption({label:fixture.lessonAnswer});
  await page.locator("#lesson-check").click();
  assert.match(await page.locator("#lesson-progress").innerText(), /0 of 6/);
  assert.ok((await page.locator("#lesson-feedback").innerText()).trim());

  for (const missed of [0, 1]) {
    const choices = [...fixture.correct];
    choices[missed] = fixture.wrong[missed];
    await openForm(page);
    await answer(page, fixture, choices);
    // The page is already showing lesson one. Its guidance must update here
    // without navigation and retain the student's in-progress lesson answer.
    await expectHelp(page, "focused", fixture.ids[missed]);
    assert.equal(await page.locator("#lesson-answer").inputValue(), fixture.lessonAnswer);
    assert.equal(await page.locator("#lesson-guide-stage").isVisible(), false);
    await page.locator("#lesson-guide-toggle").click();
    assert.equal(await page.locator("#lesson-guide-prompt").isVisible(), false);
    await page.locator("#lesson-guide-toggle").click();
    await expectHelp(page, "focused", fixture.ids[missed]);
    await page.reload();
    await expectHelp(page, "focused", fixture.ids[missed]);
  }
  await openForm(page);
  await answer(page, fixture, ["unsure", "unsure"]);
  await expectHelp(page, "guided", fixture.ids[0]);
  await page.locator("#lesson-guide-stage").click();
  await expectHelp(page, "guided", fixture.ids[1]);
  await page.reload();
  await expectHelp(page, "guided", fixture.ids[0]);
  await openForm(page);
  await page.locator('#intro-check-questions input[value="' + fixture.correct[0] + '"]').check();
  await followFirstLesson(page, "#intro-check-skip", first);
  await expectHelp(page, "guided", fixture.ids[0]);
  const options = page.locator("#lesson-select option");
  await page.locator("#lesson-select").selectOption(await options.nth(1).getAttribute("value"));
  assert.equal(await page.locator("#lesson-guide").isVisible(), false);
  assert.equal(await page.locator("#lesson-steps").isVisible(), true);
  await page.locator("#lesson-select").selectOption(fixture.first);
  await expectHelp(page, "guided", fixture.ids[0]);
  console.log("PASS", device, "film end, transcript, skip, independent start, both focused branches, stepwise help and learner overrides");
}

export async function checkIntroLessonSupport(browser, base) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("response", res => {
    if (res.url().startsWith(base) && res.status() >= 400) errors.push(res.status() + " " + res.url());
  });
  try {
    await exerciseDevice(page, base, "distek");
    await page.goto(base + "/reactors/cytiva/lessons/flow-paths");
    await expectHelp(page, "standard");
    await exerciseDevice(page, base, "cytiva");
    const filmTab = await context.newPage();
    await filmTab.goto(base + "/reactors/cytiva");
    await openForm(filmTab);
    await answer(filmTab, cases.cytiva, cases.cytiva.correct);
    await expectHelp(page, "independent");
    await filmTab.close();
    await page.goto(base + "/reactors/distek/lessons/trace-protein");
    await expectHelp(page, "guided", cases.distek.ids[0]);
    const enrolled = await page.request.post(base + "/api/water/enroll", {headers:{origin:base},
      data:{username:"check-in-student",password:"test-only-password",role:"student",classCode:"lesson-students"}});
    assert.equal(enrolled.status(), 200);
    await page.reload();
    await expectHelp(page, "standard");
    await openForm(page);
    await answer(page, cases.distek, cases.distek.correct);
    await expectHelp(page, "independent");
    const logout = await page.request.post(base + "/api/water/logout", {headers:{origin:base},data:{}});
    assert.equal(logout.status(), 200);
    await page.reload();
    await expectHelp(page, "guided", cases.distek.ids[0]);
    await checkStorageBlockedHandoff(page, base);
    assert.deepEqual(errors, []);
    console.log("PASS guest, signed-in and device-specific check-ins stay separate");
  } finally { await context.close(); }
}
