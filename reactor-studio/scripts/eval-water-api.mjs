import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { createWaterService } from "../server/water-api.mjs";
import { startWaterServer } from "../server/water-local.mjs";
import { PROFILES, runWater } from "../server/water-engine.mjs";

const directory = mkdtempSync(join(tmpdir(), "reactor-water-api-"));
const filename = join(directory, "notebook.sqlite");
const options = { filename, classId: "water-course", classCode: "water-students", instructorCode: "water-faculty" };
let primary = createWaterService(options);
let secondClass;
const db = new DatabaseSync(filename);
const password = "local-eval-password";

async function post(action, body = {}, cookie = "", expected = 200, service = primary, origin = "http://localhost") {
  const request = new Request("http://localhost/api/water/" + action, {
    method: "POST", headers: { "Content-Type": "application/json", origin, cookie }, body: JSON.stringify(body)
  });
  const res = await service.handle(request);
  const data = await res.json();
  assert.equal(res.status, expected, action + " / " + JSON.stringify(data.error || ""));
  assert.equal(res.headers.get("cache-control"), "no-store");
  return { ...data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
const account = async (name, role, service = primary, code = role === "instructor" ? options.instructorCode : options.classCode) =>
  (await post("enroll", { username: name, role, password, classCode: code }, "", 200, service)).cookie;
const trial = (project, extra = {}) => ({ projectId: project.id, revision: project.revision, mode: "blind",
  prediction: "If the fill changes the marked row should move, while a lamp shift alone should leave the level unchanged.",
  requestId: randomUUID(), ...extra });

try {
  assert.equal((await post("session")).user, null);
  await post("projects", {}, "", 401);
  await post("session", {}, "", 403, primary, "https://other.example");
  await post("enroll", { username:"teacher", password, role:"instructor", classCode:options.classCode }, "", 403);
  const alice = await account("studentA", "student");
  const bob = await account("studentB", "student");
  const teacher = await account("teacher", "instructor");
  assert.equal((await post("session", {}, alice)).user.username, "studentA");
  await post("login", {username:"studentA", password: "incorrect-credential"}, "", 401);

  const create = { title:"Two camera regions", design:{origin:"distek", regionB:0.7, strength:"code"}, requestId:randomUUID() };
  const {project} = await post("create", create, alice);
  assert.equal(project.design.strength, "code");
  assert.equal((await post("create", create, alice)).project.id, project.id);
  await post("create", {...create,title:"Different work"},alice,409);
  assert.equal((await post("projects", {}, bob)).projects.length, 0);
  assert.equal((await post("projects", {}, teacher)).projects.length, 0);
  const save = {projectId:project.id, baseRevision:1, design:{...project.design,lamp:40}, requestId:randomUUID()};
  await post("save", save, bob, 404);
  // Two tabs race on one revision. A retry of the winning request returns that exact revision.
  const contenders = [save, {...save,requestId:randomUUID(),design:{...save.design,lamp:35}}];
  const outcomes = await Promise.all(contenders.map(body => primary.handle(new Request("http://localhost/api/water/save", {
    method:"POST",headers:{"content-type":"application/json",cookie:alice},body:JSON.stringify(body)
  }))));
  assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
  const winning = contenders[outcomes.findIndex(r=>r.status===200)];
  const original = (await post("save",winning,alice)).project;
  assert.equal(original.revision,2);
  await post("save",{...winning,baseRevision:2,design:{...original.design,lamp:101},requestId:randomUUID()},alice,422);
  assert.equal((await post("projects",{},alice)).projects[0].revision,2);
  await post("save",{...winning,baseRevision:2,design:{origin:"blank"},requestId:randomUUID()},alice,422);
  await post("run",trial(project),alice,409);
  const blind=trial(original);
  await post("run",{...blind,prediction:" "},alice,400);
  const {run} = await post("run",blind,alice);
  assert.equal(run.revealed,false);
  assert.equal((await post("run",blind,alice)).run.id,run.id);
  assert.equal((await post("runs",{projectId:project.id},alice)).runs.length,1);
  assert.equal(run.prediction,blind.prediction);
  assert.equal(run.traceHash,createHash("sha256").update(JSON.stringify(run.frames)).digest("hex"));
  await post("run",{...blind,prediction:"change prediction"},alice,409);
  await post("runs",{projectId:project.id},bob,404);
  await post("getRun",{runId:run.id},bob,404);
  await post("reveal",{runId:run.id},bob,404);
  const preGuide = await post("guide",{projectId:project.id, runId:run.id, kind:"idea", message:"Suggest a new idea", mastery:{complete:true}},alice);
  assert.equal(preGuide.mastery.complete,false);
  assert.notEqual(preGuide.reply.action,"hypothesis");
  assert.equal((await post("getRun",{runId:run.id},alice)).run.references,undefined);
  await post("submit",{runId:run.id,explanation:"Testing the current estimate.",requestId:randomUUID()},alice,409);

  // With identical sensor observations, change private records in a disposable paired fixture.
  // Exercise both the same student transport and the guide before revealing either reference.
  const paired = (await post("run",trial(original),alice)).run;
  const hidden = db.prepare("SELECT * FROM runs WHERE id=?").get(run.id);
  const pairedHidden = db.prepare("SELECT * FROM runs WHERE id=?").get(paired.id);
  assert.notEqual(hidden.scenario,pairedHidden.scenario);
  db.prepare("UPDATE runs SET frames=?,events=?,trace_hash=?,refs=? WHERE id=?")
    .run(hidden.frames,hidden.events,hidden.trace_hash,JSON.stringify([{time_s:0,level_mm:777.447,temperature_C:666.448}]),paired.id);
  const redact = ({id,createdAt,...rest}) => rest;
  const publicA=(await post("getRun",{runId:run.id},alice)).run;
  const publicB=(await post("getRun",{runId:paired.id},alice)).run;
  assert.deepEqual(redact(publicA),redact(publicB));
  assert.deepEqual(publicA.manifest.clock,{duration_s:24,solverStep_s:0.25,observationStep_s:1,commandHold:"zero order"});
  assert.equal(publicA.manifest.designHash,original.modelCard.designHash);
  for(const key of ["designHash","programHash","baselineHash","modelHash","publicInputHash"]) assert.match(publicA.manifest[key],/^[0-9a-f]{64}$/);
  await post("guide",{projectId:original.id,runId:run.id,message:"Why is my sensor wrong?",frameIndex:100},alice,400);
  await post("guide",{projectId:original.id,runId:run.id,message:"Why is my sensor wrong?",frameIndex:3},alice);
  assert.equal((await post("history",{projectId:original.id},alice)).history.at(-1).frameIndex,3);
  const raw = JSON.stringify(publicB);
  assert.doesNotMatch(raw,/"(?:refs|references|scenario|seed|truth|evidenceGroup|level_mm|observedError_mm)"|777\.447|666\.448/);
  const ask = runId => post("guide",{projectId:project.id,runId,kind:"question",message:"Why is my sensor wrong?"},alice);
  const answerA=(await ask(run.id)).reply;
  const answerB=(await ask(paired.id)).reply;
  assert.equal(answerA.text,answerB.text);
  assert.equal(answerA.action,answerB.action);
  assert.doesNotMatch(JSON.stringify(answerB),/777\.447|666\.448/);
  db.prepare("UPDATE runs SET frames=?,events=?,trace_hash=?,refs=? WHERE id=?")
    .run(pairedHidden.frames,pairedHidden.events,pairedHidden.trace_hash,pairedHidden.refs,paired.id);

  const {run:released} = await post("reveal",{runId:run.id},alice);
  assert.equal(released.revealed,true);
  assert.equal(released.references.length,released.frames.length);
  assert.deepEqual(released.frames,publicA.frames);
  const pinned = runWater(original.design,{scenario:hidden.scenario,seed:hidden.seed,interventions:[]});
  assert.deepEqual(pinned.frames,run.frames);
  assert.deepEqual(pinned.references,released.references);
  const submission = {runId:run.id,explanation:"Both camera regions select a bright feature. I would compare the selected pixel with the sight glass while holding the lamp fixed.",requestId:randomUUID()};
  const frozen=(await post("submit",submission,alice)).submission;
  assert.equal((await post("submit",submission,alice)).submission.id,frozen.id);
  await post("submit",{...submission,requestId:randomUUID()},alice,409);
  assert.equal((await post("submissions",{},bob)).submissions.length,0);
  assert.equal((await post("submissions",{},teacher)).submissions.length,1);
  await post("review",{submissionId:frozen.id,feedback:"Student review"},alice,403);
  await post("replay",{submissionId:frozen.id},bob,404);
  const reviewed=await post("review",{submissionId:frozen.id,feedback:"The learner identified a specific pixel feature and linked it to this trace.",criteria:["explain"]},teacher);
  assert.equal(reviewed.submission.reviews.length,1);
  assert.ok((await post("history",{projectId:project.id},alice)).mastery.evidence.explain.includes(run.id));
  const edited=(await post("save",{...winning,baseRevision:2,requestId:randomUUID(),title:"New build",design:{...original.design,lamp:70}},alice)).project;
  const frozenRead=await post("replay",{submissionId:frozen.id},teacher);
  assert.deepEqual(frozenRead.project,original);
  assert.equal(frozenRead.run.traceHash,run.traceHash);
  assert.deepEqual(frozenRead.submission.mastery,frozen.mastery);
  assert.equal(edited.revision,3);
  assert.equal((await post("history",{projectId:project.id},alice)).mastery.complete,false);
  console.log("A01: owner isolation, atomic conflict, retry, frozen submission, instructor replay and canonical regeneration passed.");

  const diagnosis = "I will move the lamp while keeping fill fixed. If the water level changes, the marked pixels should move.";
  let gate;
  for (let caseNumber=0; caseNumber<2; caseNumber++) {
    const attempt = (await post("run",trial(edited,{prediction:diagnosis,interventions:[{time_s:17,type:"lamp",value:75}]}),alice)).run;
    const publicTrial = (await post("reveal",{runId:attempt.id},alice)).run;
    const last = publicTrial.frames.at(-1), reference = publicTrial.references.at(-1);
    assert.ok(Number.isFinite(last.regionA_mm));
    const error = Math.abs(last.regionA_mm-reference.level_mm).toFixed(1);
    const note = "My region selects a bright edge and calibration maps its pixel to mm. The measured error was "+error+
      " mm. The result could indicate a different feature, which I can check on the marked frame.";
    await post("guide",{projectId:edited.id,runId:attempt.id,kind:"observation",message:note},alice);
    gate=(await post("history",{projectId:edited.id},alice)).mastery;
    assert.equal(gate.complete,caseNumber===1);
  }
  await post("guide",{projectId:edited.id,kind:"priorIdea",message:"I have tried isolating the brightest edge."},alice);
  const innovation=await post("guide",{projectId:edited.id,kind:"idea",message:"Suggest an unfamiliar idea."},alice);
  assert.equal(innovation.reply.action,"hypothesis");
  assert.ok((await post("history",{projectId:edited.id},alice)).history.some(h=>h.role==="guide" && h.provider==="local"));
  console.log("Tutor evidence: two revealed held-out runs, measured errors, executed intervention and student's prior idea unlock one hypothesis.");

  secondClass=createWaterService({...options,classId:"other-class",instructorCode:"other-staff"});
  const otherTeacher=await account("otherTeacher","instructor",secondClass,"other-staff");
  assert.equal((await post("submissions",{},otherTeacher,200,secondClass)).submissions.length,0);
  await post("replay",{submissionId:frozen.id},otherTeacher,404,secondClass);
  await post("projects",{},alice,401,secondClass);
  assert.equal((await post("session",{},teacher,200,secondClass)).user,null);
  secondClass.close(); secondClass=null;

  const cytiva=(await post("create",{title:"Cytiva temperature control",design:{origin:"cytiva",instrument:"temperature",editor:"code"},requestId:randomUUID()},alice)).project;
  assert.ok(cytiva.templateVersion);
  const heat=(await post("run",trial(cytiva,{mode:"practice"}),alice)).run;
  assert.ok(heat.frames.every(f=>f.heaterDuty===0||f.heaterDuty===1));
  const blank=(await post("create",{title:"Own vessel",design:{origin:"blank"},requestId:randomUUID()},alice)).project;
  assert.equal(blank.templateVersion,null);
  assert.ok(Object.values(blank.design.assembly).every(v=>!v));
  const assembly = Object.fromEntries(Object.keys(blank.design.assembly).map(k=>[k,k!=="connected"]));
  const almost=(await post("save",{projectId:blank.id,baseRevision:1,design:{...blank.design,assembly},requestId:randomUUID()},alice)).project;
  assert.match((await post("run",trial(almost),alice,422)).error,/connected/i);
  const connected=(await post("save",{projectId:blank.id,baseRevision:2,design:{...almost.design,assembly:{...assembly,connected:true}},requestId:randomUUID()},alice)).project;
  const originalRun=(await post("run",trial(connected,{mode:"practice",interventions:[{time_s:5,type:"fill",value:0.1}]}),alice)).run;
  assert.equal(originalRun.events[0].status,"applied");
  await post("reveal",{runId:originalRun.id},alice);
  await post("submit",{runId:originalRun.id,explanation:"I compared my assembled camera against my vessel reference before and after filling.",requestId:randomUUID()},alice);

  const oversize={...connected.design,editor:"code",code:"A".repeat(1025)};
  await post("save",{projectId:blank.id,baseRevision:3,design:oversize,requestId:randomUUID()},alice,422);
  assert.equal((await post("projects",{},bob)).projects.length,0);
  console.log("A02: paired private states with identical learner observations and guide replies, gated references, runtime input bound and peer isolation passed.");
  console.log("U02 API: Distek, Cytiva, original empty assembly, resumable missing connection, repair, run and submit passed.");

  primary.close(); primary=createWaterService(options);
  assert.equal((await post("projects",{},alice)).projects.length,3);
  const afterRestart=await post("replay",{submissionId:frozen.id},teacher);
  assert.deepEqual(afterRestart.run,frozenRead.run);
  assert.deepEqual(afterRestart.submission,frozenRead.submission);
  assert.deepEqual(afterRestart.project,frozenRead.project);
  await post("logout",{},alice);
  await post("projects",{},alice,401);
  const again=(await post("login",{username:"studentA",password})).cookie;
  assert.equal((await post("runs",{projectId:project.id},again)).runs.length,4);
  console.log("Durability: reopened SQLite journal, class separation, logout, login and resumed replay passed.");

  const server=startWaterServer({...options,port:0,logStartup:false});
  await once(server,"listening");
  try {
    const base="http://127.0.0.1:"+server.address().port;
    const page=await fetch(base+"/");
    assert.equal(page.status,200);
    const overview=await page.text();
    assert.match(overview,/Reactor Studio/);
    assert.ok(overview.includes('href="/reactors/algae"'));
    const algae=await fetch(base+"/reactors/algae/?view=sensor");
    assert.equal(algae.url,base+"/reactors/algae?view=sensor");
    assert.equal(algae.status,200);
    assert.match(await algae.text(),/water-algae\.js/);
    assert.equal((await fetch(base+"/reactors/algae/lessons")).status,404);
    const session=await fetch(base+"/api/water/session",{method:"POST",headers:{"content-type":"application/json", cookie:again},body:"{}"});
    assert.equal((await session.json()).user.username,"studentA");
    const partial=await fetch(base+"/api/water/save",{method:"POST",headers:{"content-type":"application/json",cookie:again},
      body:JSON.stringify({...save,baseRevision:3,requestId:randomUUID()}).slice(0,-1)});
    assert.equal(partial.status,400);
    assert.equal((await post("projects",{},again)).projects.find(p=>p.id===original.id).revision,3);
    assert.equal((await fetch(base+"/server/water-engine.mjs")).status,404);
    assert.equal((await fetch(base+"/.sites-runtime/water-lab.sqlite")).status,404);
    console.log("HTTP smoke: root page, authenticated JSON session, incomplete-save recovery and static-file boundaries passed.");
    const guideCues=["intro", "sample", "reading", "decision", "harvest"];
    const tracks=["water-welcome", ...["distek","cytiva"].flatMap(device => guideCues.map(cue => "water-"+device+"-"+cue))];
    const teaser="media/teaser/reactor-studio-teaser";
    for(const name of [...tracks.map(track => track+".mp3"), teaser+".mp4"]) {
      const track=base+"/"+name;
      const metadata=await fetch(track,{method:"HEAD",headers:{Range:"bytes=2-5"}});
      assert.equal(metadata.status,200,name);
      assert.equal(metadata.headers.get("content-type"),name.endsWith(".mp4") ? "video/mp4" : "audio/mpeg");
      assert.equal(metadata.headers.get("accept-ranges"),"bytes");
      assert.equal((await metadata.arrayBuffer()).byteLength,0);
      const length=Number(metadata.headers.get("content-length"));
      assert.ok(length>256);
      const response=await fetch(track);
      assert.equal(response.status,200,name);
      const complete=Buffer.from(await response.arrayBuffer());
      assert.equal(complete.length,length);
      for(const [value,start,end] of [["bytes=64-127",64,127],["bytes=-8",length-8,length-1],["bytes="+(length-9)+"-",length-9,length-1]]) {
        const chunk=await fetch(track,{headers:{Range:value}});
        assert.equal(chunk.status,206);
        assert.equal(chunk.headers.get("content-range"),"bytes "+start+"-"+end+"/"+length);
        assert.equal(Number(chunk.headers.get("content-length")),end-start+1);
        assert.deepEqual(Buffer.from(await chunk.arrayBuffer()),complete.subarray(start,end+1));
      }
      const beyond=await fetch(track,{headers:{Range:"bytes="+length+"-"}});
      assert.equal(beyond.status,416);
      assert.equal(beyond.headers.get("content-range"),"bytes */"+length);
      assert.equal((await beyond.arrayBuffer()).byteLength,0);
    }
    for(const path of ["water-welcome.vtt", teaser+".en.vtt"]) {
      const captions=await fetch(base+"/"+path);
      assert.equal(captions.status,200,path);
      assert.match(captions.headers.get("content-type"),/^text\/vtt\b/);
      assert.match(await captions.text(),/^WEBVTT/);
    }
    const poster=await fetch(base+"/"+teaser+".jpg");
    assert.equal(poster.status,200);
    assert.equal(poster.headers.get("content-type"),"image/jpeg");
    assert.equal(Buffer.from(await poster.arrayBuffer()).readUInt16BE(0),0xffd8);
    assert.equal((await fetch(base+"/media/teaser/unlisted.mp4")).status,404);
    assert.equal((await fetch(base+"/water-unlisted.mp3")).status,404);
    console.log("Welcome, device guides and teaser passed media range checks. Teaser poster and captions served to guests.");
  } finally { await new Promise(resolve=>server.close(resolve)); }

  // Frozen source cards survive later software catalogs, including changes in hardware dimensions.
  const poseEdit=(await post("save",{projectId:edited.id,baseRevision:3,requestId:randomUUID(),design:{...edited.design,cameraHeight_mm:8}},again)).project;
  assert.deepEqual(poseEdit.modelCard.components.opticalPose.changedFields,["cameraHeight_mm"]);
  assert.equal(poseEdit.modelCard.components.opticalPose.status,"recalibration needed");
  for(const key of ["fillHeight","thermalResponse","mountFit","thermometer"]) assert.equal(poseEdit.modelCard.components[key].status,"synthetic baseline");
  assert.equal(poseEdit.modelCard.source.tolerances.cameraHeightError_mm,null);
  assert.equal(poseEdit.modelCard.source.profile.diameter_mm,PROFILES.distek.diameter_mm);
  assert.equal(poseEdit.modelCard.sourceHash,original.modelCard.sourceHash);
  assert.notEqual(poseEdit.modelCard.designHash,original.modelCard.designHash);
  const widened=(await post("save",{projectId:cytiva.id,baseRevision:1,requestId:randomUUID(),design:{...cytiva.design,vesselDiameter_mm:215}},again)).project;
  for(const key of ["opticalPose","fillHeight","thermalResponse"]) {
    assert.equal(widened.modelCard.components[key].status,"recalibration needed");
    assert.ok(widened.modelCard.components[key].changedFields.includes("vesselDiameter_mm"));
  }
  for(const key of ["mountFit","thermometer"]) assert.equal(widened.modelCard.components[key].status,"synthetic baseline");
  assert.equal((await post("getRun",{runId:heat.id},again)).project.modelCard.designHash,cytiva.modelCard.designHash);
  const manual=[{time_s:10,type:"lamp",value:26},{time_s:4,type:"fill",value:0.1},{time_s:10,type:"lamp",value:79}];
  const repeat=(await post("run",trial(poseEdit,{mode:"practice",interventions:manual}),again)).run;
  assert.deepEqual(repeat.manifest.interventions.map(e=>[e.sequence,e.time_s,e.value]),[[1,4,0.1],[2,10,26],[3,10,79]]);
  assert.equal(repeat.manifest.programHash,run.manifest.programHash);
  assert.notEqual(repeat.manifest.designHash,run.manifest.designHash);
  const matched={seed:83,scenario:"normal",interventions:manual};
  const changed=runWater(poseEdit.design,matched),baseline=runWater(edited.design,matched);
  assert.deepEqual(changed.references,baseline.references);
  assert.notEqual(changed.frames.at(-1).regionA_mm,baseline.frames.at(-1).regionA_mm);
  const modifiedCatalog={...PROFILES,distek:{...PROFILES.distek,revision:"future-teaching-test/2",diameter_mm:142}};
  const future=createWaterService({...options,catalog:modifiedCatalog});
  try {
    const read=await post("replay",{submissionId:frozen.id},teacher,200,future);
    assert.deepEqual(read.run,frozenRead.run);
    assert.deepEqual(read.project,frozenRead.project);
    const updated=(await post("create",{requestId:randomUUID(),title:"Future example",design:{origin:"distek"}},again,200,future)).project;
    assert.equal(updated.modelCard.source.profile.diameter_mm,142);
    assert.equal(updated.design.vesselDiameter_mm,142);
    assert.notEqual(updated.modelCard.sourceHash,read.project.modelCard.sourceHash);
    // A distinct catalog model cannot silently run under the mismatched installed engine.
    await post("run",trial(updated),again,409,future);
    const actual=(await post("run",trial(poseEdit,{mode:"practice"}),again,200,future)).run;
    assert.equal(actual.manifest.modelHash,repeat.manifest.modelHash);
  } finally {future.close();}
  console.log("D09: frozen template dimensions, revision-specific optical/geometry calibration dependencies, manifest hashes, ordered interventions and replay across a changed catalog passed.");
} finally {
  secondClass?.close();
  primary.close();
  db.close();
  for (const suffix of ["","-wal","-shm"]) rmSync(filename+suffix,{force:true});
  rmdirSync(directory);
}
