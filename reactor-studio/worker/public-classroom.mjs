import {parseReactorPath, reactorRedirect} from "../public/water-reactor-routes.js";
export {Classroom} from "./classroom.mjs";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/water/")) {
      const classroom = env.CLASSROOM.getByName("reactor-studio");
      return classroom.fetch(request);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {status:405, headers:{Allow:"GET, HEAD"}});
    }
    const redirect = reactorRedirect(url);
    if (redirect) return Response.redirect(new URL(redirect, url), 308);

    if (url.pathname === "/") url.pathname = "/water-lab.html";
    else if (parseReactorPath(url.pathname)) url.pathname = "/water-manufacturing.html";
    return env.ASSETS.fetch(new Request(url, request));
  }
};
