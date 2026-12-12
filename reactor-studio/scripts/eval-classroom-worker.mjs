import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Run against a disposable "wrangler dev --local" classroom. The test creates
// records in its Durable Object and never uses the public student's classroom.
const endpoint = new URL(process.argv[2] ?? "http://127.0.0.1:4198");
assert.ok(endpoint.protocol === "http:" && ["localhost", "127.0.0.1"].includes(endpoint.hostname));
const base = endpoint.origin;
const username = "student-" + randomUUID();
const password = randomUUID();
let cookie = "";
async function post(action, body = {}, expected = 200) {
  const response = await fetch(base + "/api/water/" + action, {
    method: "POST",
    headers: {"Content-Type":"application/json", origin:base, cookie},
    body: JSON.stringify(body)
  });
  const result = await response.json();
  assert.equal(response.status, expected, action + ": " + (result.error ?? response.status));
  if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
  return result;
}

assert.equal((await post("session")).user, null);
await post("enroll", {username, password, role:"instructor", classCode:"LAB"}, 403);
await post("enroll", {username, password, role:"instructor", classCode:""}, 403);
const credentials = {username, password, role:"student", classCode:"LAB"};
assert.equal((await post("enroll", credentials)).user.role, "student");
await post("enroll", credentials, 409);
assert.equal((await post("session")).user.username, username);
const create = {title:"Filter observation", design:{origin:"cytiva", strength:"code"}, requestId:randomUUID()};
const {project} = await post("create", create);
assert.equal((await post("create", create)).project.id, project.id);
const save = {projectId:project.id, baseRevision:project.revision, design:{...project.design,lamp:42}, requestId:randomUUID()};
const {project:updated} = await post("save", save);
assert.equal(updated.revision, 2);
const conflicting = {...save, requestId:randomUUID()};
await post("save", conflicting, 409);
assert.equal((await post("projects")).projects[0].revision, 2);
// The failed transaction cannot consume an idempotency key.
const {project:recovered} = await post("save", {...conflicting, baseRevision:2});
assert.equal(recovered.revision, 3);
const {run} = await post("run", {projectId:project.id, revision:3, mode:"blind",
  prediction:"I expect the measured level to change if the fill changes.", requestId:randomUUID()});
assert.ok(run.frames.length > 1);
assert.equal(run.revealed, false);
await post("guide", {projectId:project.id,runId:run.id,kind:"question",message:"Which reading could I compare?"});
const {history} = await post("history", {projectId:project.id});
const guide = history.find(turn => turn.role === "guide");
assert.equal(guide.provider, "local");
assert.equal(guide.frameIndex, run.frames.length - 1);
assert.equal((await post("reveal", {runId:run.id})).run.revealed, true);
const {submission} = await post("submit", {runId:run.id, explanation:"I compared the released trace to the marked camera level.", requestId:randomUUID()});
await post("review", {submissionId:submission.id, feedback:"A student cannot publish an instructor review."}, 403);
await post("logout");
assert.equal((await post("session")).user, null);
await post("projects", {}, 401);
await post("login", {username, password:randomUUID()}, 401);
await post("login", {username, password});
assert.equal((await post("projects")).projects[0].id, project.id);
assert.equal((await post("getRun", {runId:run.id})).run.traceHash, run.traceHash);
console.log("PASS local Worker classroom: guest access, student enrollment/login, instructor restrictions, revision rollback and retry, persisted run, guide, submission and replay.");
