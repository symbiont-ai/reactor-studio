const decisionPoint = 75;

export function createManufacturingGuide({device, cues, samplePoint, frameAtCursor, sampleAtCursor, runIsPlaying, playRun, pauseRun}) {
  const byId = id => document.getElementById(id);
  const panel = byId("manufacturing-guide");
  const audio = byId("guide-audio");
  const toggle = byId("guide-toggle");
  const listen = byId("guide-listen");
  const caption = byId("guide-caption");
  const status = byId("guide-status");
  const initialCaption = caption.textContent;
  let enabled = false;
  let cue = null;
  let revision = 0;
  let advanceAfterIntro = false;
  let statusBeforeFailure = null;

  const transcript = byId("guide-transcript").querySelector("dl");
  for (const passage of Object.values(cues)) {
    const title = document.createElement("dt");
    const line = document.createElement("dd");
    title.textContent = passage.title;
    line.textContent = passage.text;
    transcript.append(title, line);
  }
  panel.hidden = false;

  function currentCue() {
    const frame = frameAtCursor();
    if (frame.harvested) return "harvest";
    if (frame.progress >= decisionPoint) return "decision";
    if (sampleAtCursor()) return "reading";
    return frame.progress >= samplePoint ? "sample" : "intro";
  }

  function updateControls() {
    const frame = frameAtCursor();
    const stopped = enabled && !runIsPlaying();
    toggle.textContent = enabled ? "Turn off guide" : "Start guided run";
    toggle.setAttribute("aria-pressed", String(enabled));
    listen.hidden = !enabled;
    if (enabled) {
      listen.textContent = !audio.paused && !audio.ended ? "Pause voice"
        : audio.currentTime > 0 && !audio.ended ? "Resume voice" : "Replay voice";
    }
    const emptyPool = device === "cytiva" && frame.collectedL === 0;
    byId("guide-sample").hidden = !stopped || frame.harvested || cue === "intro" || emptyPool;
    byId("guide-harvest").hidden = !stopped || frame.harvested || frame.progress < 1 || !["reading","decision"].includes(cue);
    byId("guide-continue").hidden = !stopped || frame.harvested;
    status.hidden = !enabled || !status.textContent;
  }

  function stopSpeech() {
    revision++;
    advanceAfterIntro = false;
    statusBeforeFailure = null;
    audio.pause();
  }

  function speak() {
    const request = revision;
    if (statusBeforeFailure !== null) {
      status.textContent = statusBeforeFailure;
      statusBeforeFailure = null;
    }
    if (audio.error) audio.load();
    audio.play().catch(error => {
      if (request !== revision || !enabled || error.name === "AbortError") return;
      statusBeforeFailure = status.textContent;
      status.textContent = "Audio could not play. Read the passage here, retry the voice, or continue the run.";
      updateControls();
    });
    updateControls();
  }

  function present(key, audible, {advance = false, report = ""} = {}) {
    if (!enabled) return;
    stopSpeech();
    cue = key;
    panel.dataset.cue = key;
    caption.textContent = cues[key].text;
    // Each passage is its own file. A late media event cannot move the run to a past cue.
    audio.src = "/water-" + device + "-" + key + ".mp3";
    advanceAfterIntro = advance;
    if (report) status.textContent = report;
    else if (key === "intro") status.textContent = advance ? "The run starts after this introduction." : "Continue when you are ready.";
    else if (key === "harvest") status.textContent = byId("outcome-copy").textContent;
    else status.textContent = "Run paused at " + frameAtCursor().progress + "%.";
    updateControls();
    if (audible) speak();
  }

  function startHere() {
    pauseRun();
    const key = currentCue();
    present(key, true, {advance:key === "intro"});
  }

  toggle.addEventListener("click", () => {
    enabled = !enabled;
    if (enabled) { startHere(); return; }
    stopSpeech();
    cue = null;
    delete panel.dataset.cue;
    caption.textContent = initialCaption;
    status.textContent = "";
    audio.removeAttribute("src");
    audio.load();
    updateControls();
  });
  listen.addEventListener("click", () => {
    if (!enabled) return;
    if (!audio.paused && !audio.ended) { audio.pause(); updateControls(); return; }
    // Hold the run while a learner listens to or replays an explanation.
    if (runIsPlaying()) { pauseRun(); present(currentCue(), true); return; }
    if (audio.ended) audio.currentTime = 0;
    speak();
  });
  audio.addEventListener("ended", () => {
    if (!enabled || !audio.ended) return;
    if (advanceAfterIntro && cue === "intro" && !document.hidden) {
      advanceAfterIntro = false;
      playRun();
    } else updateControls();
  });
  for (const event of ["playing","pause"]) audio.addEventListener(event, updateControls);

  byId("guide-continue").addEventListener("click", () => { playRun(); byId("demo-play").focus({preventScroll:true}); });
  byId("guide-sample").addEventListener("click", () => byId("demo-sample").click());
  byId("guide-harvest").addEventListener("click", () => byId("demo-harvest").click());
  function quiet() {
    stopSpeech();
    if (enabled) updateControls();
  }
  // Leaving the tab must never advance the experiment when the introduction ends.
  document.addEventListener("visibilitychange", () => { if (document.hidden) quiet(); });
  window.addEventListener("pagehide", quiet);

  return {
    play() {
      if (!enabled) return;
      stopSpeech();
      status.textContent = "Run playing.";
      updateControls();
    },
    pause() {
      if (enabled) present(currentCue(), false);
    },
    seek(audible = false) {
      if (enabled) present(currentCue(), audible);
    },
    step() {
      if (!enabled) return;
      const {harvested, progress} = frameAtCursor();
      if (!harvested && progress !== samplePoint && progress !== decisionPoint) return;
      pauseRun();
      present(harvested ? "harvest" : progress === samplePoint ? "sample" : "decision", true);
    },
    sampled(sample, report) {
      if (!enabled) return;
      const {harvested} = frameAtCursor();
      if (sample.status === "unavailable") {
        present(harvested ? "harvest" : "sample", true, {report:sample.message});
        return;
      }
      const key = harvested && device === "distek" ? "harvest" : "reading";
      present(key, true, {report});
    },
    restart() {
      if (enabled) startHere();
    }
  };
}
