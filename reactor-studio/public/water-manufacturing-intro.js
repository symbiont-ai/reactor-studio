import {reactorPath} from "./water-reactor-routes.js";

const element = id => document.getElementById(id);

function setupIntroCheckIn({device, inLessons, checkIn, video, panel, guideAudio, pauseWorkbench}) {
  const opener = element("intro-check-open");
  const section = element("intro-checkin");
  const title = element("intro-check-title");
  const form = element("intro-check-form");
  const audio = element("intro-check-audio");
  const listen = element("intro-check-listen");
  let visited = false;

  for (const question of checkIn.questions) {
    const group = document.createElement("fieldset");
    group.dataset.question = question.id;
    const legend = document.createElement("legend");
    legend.textContent = question.prompt;
    group.append(legend);
    for (const option of question.options) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = question.id;
      input.value = option.id;
      input.required = true;
      label.append(input, option.label);
      group.append(label);
    }
    element("intro-check-questions").append(group);
  }

  function showAnswers(saved) {
    for (const question of checkIn.questions) form.elements[question.id].value = saved?.[question.id] ?? "";
    title.textContent = "Two questions from your guide";
    form.hidden = false;
    element("intro-check-result").hidden = true;
  }

  function showFeedback() {
    const {mode, missed} = checkIn.support();
    title.textContent = "Your first lesson";
    const guidance = {
      independent:"You’re ready to investigate on your own. I’ll keep the first lesson’s hints tucked away until you ask.",
      focused:"I’ll give you one prompt in the first lesson to help you investigate this idea.",
      guided:"I’ll walk you through the first observations and help you practice these ideas."
    };
    element("intro-check-feedback").textContent = guidance[mode];
    const list = element("intro-check-focus");
    list.replaceChildren(...missed.map(question => {
      const item = document.createElement("li");
      item.textContent = question.focus;
      return item;
    }));
    list.hidden = missed.length === 0;
    form.hidden = true;
    element("intro-check-result").hidden = false;
  }

  function stopVoice() {
    audio.pause();
  }

  function speak(automatic) {
    if (automatic && (video.muted || video.volume === 0 || document.hidden)) return;
    video.pause();
    pauseWorkbench();
    audio.src = "/media/intros/" + device + "-questions.mp3";
    audio.volume = video.volume || 1;
    element("intro-check-audio-status").textContent = "";
    audio.play().catch(error => {
      if (!automatic && error.name !== "AbortError") element("intro-check-audio-status").textContent = "You can read both questions below.";
    });
  }

  function updateOpener() {
    opener.setAttribute("aria-expanded", String(!section.hidden));
    opener.textContent = section.hidden
      ? (checkIn.read() ? "Review the guide’s questions" : "Answer the guide’s questions")
      : "Close check-in";
  }

  async function openQuestions(automatic = false) {
    await checkIn.ready;
    if (!panel.open || !section.hidden) return;
    const saved = checkIn.read();
    if (saved) showFeedback();
    else showAnswers(null);
    section.hidden = false;
    updateOpener();
    if (!automatic || panel.contains(document.activeElement) || document.activeElement === document.body) title.focus();
    if (automatic && !saved && !visited) speak(true);
    else {
      video.pause();
      if (!automatic) pauseWorkbench();
    }
    visited = true;
  }

  function closeQuestions() {
    stopVoice();
    section.hidden = true;
    updateOpener();
  }

  opener.addEventListener("click", () => { if (section.hidden) openQuestions(); else closeQuestions(); });
  video.addEventListener("ended", () => openQuestions(true));
  element("intro-check-retry").addEventListener("click", () => {
    showAnswers(checkIn.read());
    title.focus();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const responses = Object.fromEntries(new FormData(form));
    if (!checkIn.submit(responses)) return;
    stopVoice();
    showFeedback();
    title.focus();
  });
  listen.addEventListener("click", () => { if (audio.paused) speak(false); else stopVoice(); });
  for (const type of ["play", "pause", "ended"]) audio.addEventListener(type, () => {
    listen.setAttribute("aria-pressed", String(!audio.paused));
    listen.textContent = audio.paused ? "Hear the questions" : "Stop narration";
  });
  for (const link of [element("intro-check-continue"), element("intro-check-skip")]) {
    link.href = reactorPath(device, true, checkIn.firstLessonId) + "#lesson-title";
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      stopVoice();
      const picker = element("lesson-select");
      if (!inLessons && checkIn.carryToLesson(link.href)) {
        event.preventDefault();
        return;
      }
      if (!inLessons || ![...picker.options].some(option => option.value === checkIn.firstLessonId)) return;
      event.preventDefault();
      if (picker.value !== checkIn.firstLessonId) {
        picker.value = checkIn.firstLessonId;
        picker.dispatchEvent(new Event("change"));
      }
      panel.open = false;
      element("lesson-title").focus();
    });
  }
  panel.addEventListener("toggle", () => { if (!panel.open) closeQuestions(); });
  video.addEventListener("play", () => { if (!video.paused) stopVoice(); });
  guideAudio.addEventListener("play", () => { if (!guideAudio.paused) stopVoice(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopVoice(); });
  window.addEventListener("pagehide", stopVoice);
  checkIn.subscribe(() => {
    updateOpener();
    if (!section.hidden && form.hidden) {
      if (checkIn.read()) showFeedback();
      else showAnswers(null);
    }
  });
  checkIn.ready.then(() => { updateOpener(); opener.hidden = false; });
}

export function setupProcessIntroduction({device, inLessons, product, pauseWorkbench, checkIn}) {
  const panel = element("process-intro");
  const video = element("intro-video");
  const guideAudio = element("guide-audio");
  const base = "/media/intros/" + device + "-intro";
  const status = element("intro-status");
  const chapters = element("intro-chapters");

  function report(message) {
    status.textContent = message;
    status.hidden = false;
  }

  function loadMedia() {
    if (video.hasAttribute("src")) return;
    video.poster = base + ".jpg";
    element("intro-captions").src = base + ".vtt";
    video.src = base + ".mp4";
  }

  async function loadTranscript() {
    try {
      const response = await fetch(base + ".json");
      if (!response.ok) throw Error("Transcript unavailable");
      const {title, scenes, sources} = await response.json();
      element("intro-title").textContent = title;
      for (const {heading, narration, startSeconds} of scenes) {
        const name = document.createElement("h3");
        name.textContent = heading;
        const passage = document.createElement("p");
        passage.textContent = narration;
        element("intro-passages").append(name, passage);
        if (!Number.isFinite(startSeconds) || startSeconds < 0) continue;
        const timestamp = document.createElement("time");
        timestamp.dateTime = "PT" + startSeconds + "S";
        timestamp.textContent = Math.floor(startSeconds / 60) + ":" + String(Math.floor(startSeconds % 60)).padStart(2, "0");
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("aria-label", "Play " + heading + " at " + timestamp.textContent);
        button.append(timestamp, heading);
        button.addEventListener("click", () => {
          loadMedia();
          video.currentTime = startSeconds;
          video.play().catch(error => {
            if (error.name !== "AbortError") report("Use the video controls to play this chapter, or read the transcript.");
          });
        });
        const row = document.createElement("li");
        row.append(button);
        chapters.querySelector("ol").append(row);
      }
      for (const {label, url} of sources) {
        const link = document.createElement("a");
        link.textContent = label;
        link.href = url;
        const row = document.createElement("li");
        row.append(link);
        element("intro-sources").append(row);
      }
      chapters.hidden = chapters.querySelector("ol").childElementCount === 0;
      element("intro-transcript").hidden = false;
    } catch {
      report("The transcript could not load. English captions are available in the video controls.");
    }
  }

  element("intro-title").textContent = product;
  panel.open = !inLessons;
  panel.hidden = false;
  if (panel.open) loadMedia();
  loadTranscript();
  panel.addEventListener("toggle", () => {
    if (panel.open) loadMedia();
    else video.pause();
  });
  video.addEventListener("play", () => { if (!video.paused) pauseWorkbench(); });
  guideAudio.addEventListener("play", () => { if (!guideAudio.paused) video.pause(); });
  setupIntroCheckIn({device, inLessons, checkIn, video, panel, guideAudio, pauseWorkbench});
  video.addEventListener("error", () => report("The video could not play. Read the transcript below."));
  document.addEventListener("visibilitychange", () => { if (document.hidden) video.pause(); });
  window.addEventListener("pagehide", () => video.pause());
}
