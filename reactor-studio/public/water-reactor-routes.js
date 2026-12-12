export function parseReactorPath(pathname) {
  const match = /^\/reactors\/(distek|cytiva)(?:\/(lessons)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?)?\/?$/.exec(pathname);
  if (!match) return null;
  return {device:match[1], inLessons:Boolean(match[2]), lessonId:match[3] ?? ""};
}

export function reactorPath(device, inLessons = false, lessonId = "") {
  const base = "/reactors/" + device;
  if (!inLessons) return base;
  return base + "/lessons" + (lessonId ? "/" + encodeURIComponent(lessonId) : "");
}
