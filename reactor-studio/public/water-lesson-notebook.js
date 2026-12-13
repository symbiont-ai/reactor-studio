// Keep the original notebook keys so prior lesson work and new intro answers
// belong to the same student and device in this browser.
export async function openLessonNotebook(device, {restoreRun = false} = {}) {
  const message = document.getElementById("lesson-storage");
  let store;
  let prefix;
  try {
    const response = await fetch("/api/water/session", {method:"POST", credentials:"same-origin",
      headers:{"Content-Type":"application/json"}, body:"{}", signal:AbortSignal.timeout(4000)});
    if (!response.ok) throw Error("Session unavailable");
    const {user} = await response.json();
    prefix = "reactor-lessons/v1/" + (user?.id ?? "guest") + "/" + device + "/";
    store = window.localStorage;
    const saved = user
      ? "Lesson work is saved for your account in this browser."
      : "Lesson work is saved in this browser’s guest notebook.";
    message.textContent = restoreRun ? saved : saved + " Reopening the workbench starts a fresh run.";
  } catch {
    message.textContent = "Lesson work is available for this visit. Browser saving is unavailable.";
  }
  const temporary = new Map();
  return {
    scope: prefix ?? "visit/" + device,
    isTemporary(key) { return temporary.has(key); },
    read(key) {
      if (temporary.has(key)) return temporary.get(key);
      try { return JSON.parse(store?.getItem(prefix + key) ?? "null"); }
      catch { return null; }
    },
    write(key, value) {
      try {
        if (!store) { temporary.set(key, value); return; }
        store.setItem(prefix + key, JSON.stringify(value));
        temporary.delete(key);
      } catch {
        temporary.set(key, value);
        message.textContent = "Browser saving is unavailable. Your work is available for this visit.";
      }
    },
    onExternalChange(key, refresh) {
      if (!store) return;
      window.addEventListener("storage", event => {
        if (event.storageArea === store && (event.key === prefix + key || event.key === null)) {
          temporary.delete(key);
          refresh();
        }
      });
      window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
    }
  };
}
