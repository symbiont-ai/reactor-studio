export function parseReactorPath(pathname) {
  if (pathname === "/reactors/algae" || pathname === "/reactors/algae/") {
    return {device:"algae", inLessons:false, lessonId:""};
  }
  const match = /^\/reactors\/(distek|cytiva)(?:\/(lessons)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?)?\/?$/.exec(pathname);
  if (!match) return null;
  return {device:match[1], inLessons:Boolean(match[2]), lessonId:match[3] ?? ""};
}

export function classroomAssetPath(pathname) {
  if (pathname === "/") return "/water-lab.html";
  const route = parseReactorPath(pathname);
  if (!route) return pathname;
  return route.device === "algae" ? "/water-algae.html" : "/water-manufacturing.html";
}

export function reactorPath(device, inLessons = false, lessonId = "") {
  const base = "/reactors/" + device;
  if (!inLessons) return base;
  return base + "/lessons" + (lessonId ? "/" + encodeURIComponent(lessonId) : "");
}

export function reactorRedirect(url) {
  if (url.pathname === "/water-manufacturing.html") {
    const params = new URLSearchParams(url.search);
    const device = params.get("device") === "cytiva" ? "cytiva" : "distek";
    const inLessons = params.get("view") === "lessons" || params.has("lesson");
    const requested = params.get("lesson") ?? "";
    const lessonId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requested) ? requested : "";
    for (const key of ["device", "view", "lesson"]) params.delete(key);
    const query = params.toString();
    return reactorPath(device, inLessons, lessonId) + (query ? "?" + query : "");
  }
  if (!url.pathname.endsWith("/")) return null;
  const route = parseReactorPath(url.pathname);
  return route ? reactorPath(route.device, route.inLessons, route.lessonId) + url.search : null;
}
