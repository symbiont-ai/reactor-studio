// Run with node --experimental-sqlite scripts/eval-water-load.mjs.
// Client and HTTP/SQLite server run in separate Node processes on this machine.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { arch, cpus, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startWaterServer } from "../server/water-local.mjs";

const CONCURRENCY=25;
const classCode="load-test-students";
const instructorCode="load-test-faculty";
const prediction="I expect moving the lamp at fixed fill to change a reflection, while a true waterline stays in place.";
const password="disposable-session-password";

function percentile(values,p) {
  const ordered=[...values].sort((a,b)=>a-b);
  return ordered[Math.ceil(ordered.length*p/100)-1];
}

async function runBenchmark() {
  const directory=mkdtempSync(join(tmpdir(),"reactor-water-load-"));
  const filename=join(directory,"class.sqlite");
  const child=fork(fileURLToPath(import.meta.url),["--serve",filename],{stdio:["ignore","ignore","inherit","ipc"]});
  let origin;
  try {
    const [{port}]=await Promise.race([
      once(child,"message"),
      once(child,"exit").then(([code])=>{throw Error("Load-test server exited before startup ("+code+")");})
    ]);
    origin="http://127.0.0.1:"+port;
    async function post(action,body={},cookie="",expected=200) {
      const res=await fetch(origin+"/api/water/"+action,{
        method:"POST",headers:{"content-type":"application/json",origin,cookie},
        body:JSON.stringify(body),signal:AbortSignal.timeout(60000)
      });
      const result=await res.json();
      assert.equal(res.status,expected,action+" "+(result.error??""));
      return {...result,cookie:res.headers.get("set-cookie")?.split(";")[0]};
    }
    const students=Array.from({length:CONCURRENCY},(_,i)=>({username:"student-"+i}));
    const distribution=[];
    let totalStart=performance.now();
    async function stage(name,callback) {
      const samples=await Promise.all(students.map(async(student,i)=>{
        const start=performance.now();
        await callback(student,i);
        return performance.now()-start;
      }));
      distribution.push({name,samples});
    }
    await stage("Enrollment",async s=>{
      const {cookie,user}=await post("enroll",{username:s.username,password,classCode,role:"student"});
      assert.equal(user.username,s.username); s.cookie=cookie;
    });
    await stage("Create project",async (s,i)=>{
      const origin=["distek","cytiva","blank"][i%3];
      const {project}=await post("create",{title:s.username+" sensor",design:{origin},requestId:randomUUID()},s.cookie);
      s.project=project;
    });
    await stage("Save revision",async (s,i)=>{
      const assembly=Object.fromEntries(Object.keys(s.project.design.assembly).map(k=>[k,true]));
      const design={...s.project.design,regionB:0.67+(i%5)*0.01,assembly};
      const {project}=await post("save",{projectId:s.project.id,design,baseRevision:1,requestId:randomUUID()},s.cookie);
      assert.equal(project.revision,2); s.project=project;
    });
    await stage("Simulate + deliver frames",async s=>{
      const {run}=await post("run",{projectId:s.project.id,revision:2,prediction,mode:"blind",requestId:randomUUID(),
        interventions:[{type:"lamp",time_s:14,value:65}]},s.cookie);
      assert.equal(run.prediction,prediction);
      assert.equal(run.revealed,false);
      assert.equal(run.references,undefined);
      assert.equal(run.events[0].status,"applied");
      s.runId=run.id; s.hash=run.traceHash;
    });
    await stage("Reveal reference + frames",async s=>{
      const {run}=await post("reveal",{runId:s.runId},s.cookie);
      assert.equal(run.traceHash,s.hash);
      assert.equal(run.references.length,run.frames.length);
    });
    await stage("Submit frozen evidence",async s=>{
      const {submission}=await post("submit",{runId:s.runId,explanation:"I compared the marked regions and independent reference across a lamp move.",requestId:randomUUID()},s.cookie);
      assert.equal(submission.username,s.username); s.submissionId=submission.id;
    });
    await stage("Read own notebook",async s=>{
      const {submissions}=await post("submissions",{},s.cookie);
      assert.deepEqual(submissions.map(item=>item.id),[s.submissionId]);
      assert.equal(submissions[0].username,s.username);
    });
    await stage("Replay frozen submission",async s=>{
      const {project,run,submission}=await post("replay",{submissionId:s.submissionId},s.cookie);
      assert.equal(project.id,s.project.id); assert.equal(run.id,s.runId);
      assert.equal(run.traceHash,s.hash); assert.equal(submission.username,s.username);
    });
    await stage("Attempt adjacent peer replay",async (s,i)=>{
      const peer=students[(i+1)%students.length];
      await post("replay",{submissionId:peer.submissionId},s.cookie,404);
    });
    const wall=performance.now()-totalStart;
    assert.equal(new Set(students.map(s=>s.project.id)).size,CONCURRENCY);
    assert.equal(new Set(students.map(s=>s.runId)).size,CONCURRENCY);
    assert.equal(new Set(students.map(s=>s.submissionId)).size,CONCURRENCY);
    const {cookie}=await post("enroll",{role:"instructor",username:"faculty",classCode:instructorCode,password});
    const {submissions}=await post("submissions",{},cookie);
    assert.deepEqual(submissions.map(s=>s.id).sort(),students.map(s=>s.submissionId).sort());
    console.log("U01 loopback pilot · "+process.version+" · "+platform()+" "+arch()+" · "+cpus()[0].model);
    console.log("25 concurrent students per stage; milliseconds include request, JSON transfer and client parse. One run, no warm-up.");
    console.table(distribution.map(({name,samples})=>({stage:name,n:samples.length,p50_ms:Math.round(percentile(samples,50)),p95_ms:Math.round(percentile(samples,95))})));
    console.log("25/25 finished and replayed distinct submissions; 25/25 adjacent peer replays denied; instructor saw all 25.");
    const nonModel=distribution.filter(d=>d.name!=="Simulate + deliver frames").flatMap(d=>d.samples);
    console.log("HTTP p95 excluding simulation: "+Math.round(percentile(nonModel,95))+" ms across "+nonModel.length+" requests. Total staged wall time: "+(wall/1000).toFixed(2)+" s.");
  } finally {
    if(child.connected) {
      const closed=once(child,"exit");
      child.send("stop");
      await closed;
    }
    for(const suffix of ["","-wal","-shm"]) rmSync(filename+suffix,{force:true});
    rmdirSync(directory);
  }
}

if(process.argv[2]==="--serve") {
  const server=startWaterServer({filename:process.argv[3],classCode,instructorCode,port:0,logStartup:false});
  await once(server,"listening");
  process.send({port:server.address().port});
  process.once("message",()=>server.close(()=>process.disconnect()));
} else {
  await runBenchmark();
}
