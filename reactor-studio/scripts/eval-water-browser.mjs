import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, rm } from "node:fs/promises";
import { resolve, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { arch, cpus, platform } from "node:os";
import { startWaterServer } from "../server/water-local.mjs";

// Install Playwright and Chromium separately, or point PLAYWRIGHT_MODULE at an existing installation.
async function browserTools() {
  const custom=process.env.PLAYWRIGHT_MODULE;
  if (custom) return import(isAbsolute(custom) ? pathToFileURL(custom).href : custom);
  for (const pkg of ["playwright","playwright-core"]) {
    try { return await import(pkg); }
    catch (error) { if (error.code!=="ERR_MODULE_NOT_FOUND") throw error; }
  }
  throw Error("Set PLAYWRIGHT_MODULE to playwright/index.mjs or install Playwright with its Chromium browser.");
}

const {chromium}=await browserTools();
const output=fileURLToPath(new URL("../.sites-runtime/water-browser/",import.meta.url));
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:["--autoplay-policy=document-user-activation-required"],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})});
// Each invocation starts a fresh class and a fresh database without touching a student's local files.
const server=startWaterServer({port:0, filename:":memory:",classCode:"BROWSER-LAB",instructorCode:"BROWSER-REVIEW"});
await once(server,"listening");
const url="http://127.0.0.1:"+server.address().port;
const narrow={width:360,height:800}, desktop={width:1586,height:992};
const errors=[];
const studentContext=await browser.newContext({viewport:narrow,reducedMotion:"reduce"});
const teacherContext=await browser.newContext({viewport:desktop,reducedMotion:"reduce"});
const student=await studentContext.newPage(), teacher=await teacherContext.newPage();
for (const page of [student,teacher]) {
  page.setDefaultTimeout(6500);
  page.on("pageerror",e=>errors.push(e.message));
}
const id=(name)=>student.locator("#"+name);
const active=el=>document.activeElement===el;
const ready=async page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
const shot=async (page,name)=>page.screenshot({path:resolve(output,name+".png"),fullPage:true});

// Real Tab navigation catches unreachable controls; direct DOM focus would mask that failure.
async function tabTo(target,page=student) {
  await target.waitFor({state:"visible"});
  for(let i=0;i<130;i++){
    if(await target.evaluate(active)) return;
    await page.keyboard.press("Tab");
  }
  throw Error("Keyboard could not reach "+await target.getAttribute("id")+" ("+await target.textContent()+")");
}
async function activate(target,page=student,key="Enter"){
  await tabTo(target,page);
  await page.keyboard.press(key);
}
async function write(target,value,page=student) {
  await tabTo(target,page);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(value);
}
async function choose(target,visibleName,page=student) {
  await tabTo(target,page);
  const index=await target.locator("option").evaluateAll((options,text)=>options.findIndex(x=>x.textContent===text),visibleName);
  assert.ok(index>=0,"Unknown option: "+visibleName);
  await page.keyboard.press("Home");
  for(let i=0;i<index;i++) await page.keyboard.press("ArrowDown");
  assert.equal(await target.locator("option:checked").textContent(),visibleName);
}
async function designTab(name) {
  const target=id("tab-"+name);
  const current=student.getByRole("tab",{selected:true});
  await tabTo(current);
  for(let i=0;i<3 && (await target.getAttribute("aria-selected"))!=="true";i++) await student.keyboard.press("ArrowRight");
  assert.equal(await target.getAttribute("aria-selected"),"true",name+" tab did not select");
}
async function expectText(locator,text) {
  const handle=await locator.elementHandle();
  await locator.page().waitForFunction(([node,expected])=>node.textContent.includes(expected),[handle,text]);
}
async function response(page,action,perform) {
  const awaited=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/water/"+action);
  await perform();
  const res=await awaited;
  assert.ok(res.ok(), "Unexpected "+action+" HTTP "+res.status()+": "+(!res.ok()?(await res.json()).error:""));
  return res.json();
}
async function fits(page,targets) {
  const layout=await page.evaluate(ids=>({viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,
    rects:ids.map(name=>{
      const rect=document.getElementById(name).getBoundingClientRect();
      return {name,left:rect.left,right:rect.right,width:rect.width};
    })}),targets);
  assert.ok(layout.pageWidth<=layout.viewport+1,"Horizontal page overflow "+JSON.stringify(layout));
  for(const box of layout.rects) assert.ok(box.width>0&&box.left>=-1&&box.right<=layout.viewport+1,"Control clipped: "+JSON.stringify(box));
}
async function enroll(page,username,role,code) {
  await page.goto(url);
  const field=name=>page.locator("#"+name);
  await write(field("username"),username,page);
  await write(field("password"),"TransientWaterClass2026",page);
  if(role==="instructor")await choose(field("role"),"Instructor",page);
  await write(field("class-code"),code,page);
  await response(page,"enroll",()=>activate(field("auth-submit"),page));
  await page.locator(".project-option").first().waitFor();
}
async function startProject(origin,title,instrument) {
  const option=student.getByRole("button",{name:origin});
  await activate(option);
  const dialog=student.getByRole("dialog");
  if(instrument)await choose(dialog.getByLabel("First instrument"),instrument);
  await write(dialog.getByLabel("Project name"),title);
  await response(student,"create",()=>activate(dialog.getByRole("button",{name:/Create project/})));
  await expectText(id("page-title"),title);
}
async function trial(prediction,condition,extra={}) {
  await designTab("experiment");
  if(condition)await choose(id("practice-condition"),condition);
  await write(id("prediction"),prediction);
  if(extra.offline){
    await studentContext.setOffline(true);
    try {
      await activate(id("run-trial"));
      await student.waitForFunction(()=>document.querySelector("#notice")?.dataset.level==="error");
      assert.equal(await id("prediction").inputValue(),prediction);
    } finally { await studentContext.setOffline(false); }
  }
  const data=await response(student,"run",()=>activate(id("run-trial")));
  assert.ok(data.run.frames.length>1);
  assert.equal(data.run.prediction,prediction);
  assert.ok(!data.run.revealed);
  assert.ok(!data.run.references?.length);
  await expectText(id("recorded-prediction"),prediction);
  assert.equal(await id("reading-ref").textContent(),"Sealed");
  return data.run;
}
async function reveal() {
  const data=await response(student,"reveal",()=>activate(id("reveal-reference")));
  await expectText(id("reveal-reference"),"revealed");
  return data.run;
}
function short(label){console.log("PASS",label);}

async function interactiveTimings() {
  const fps=await id("scene").evaluate(async canvas=>{
    const samples=[];
    let last=await new Promise(requestAnimationFrame);
    for(let i=0;i<48;i++){
      canvas.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",cancelable:true,bubbles:true}));
      const now=await new Promise(requestAnimationFrame);
      if(i>=8)samples.push(now-last);
      last=now;
    }
    samples.sort((a,b)=>a-b);
    return 1000/samples[Math.floor(samples.length/2)];
  });
  await designTab("program");
  const samples=[];
  for(let i=0;i<24;i++){
    const before=performance.now();
    await student.keyboard.press("ArrowRight");
    await ready(student);
    samples.push(performance.now()-before);
  }
  samples.sort((a,b)=>a-b);
  const p95=samples[Math.ceil(samples.length*0.95)-1];
  console.log("Interactive measurements: "+fps.toFixed(1)+" median orbit fps (40 measured intervals), "+p95.toFixed(1)+" ms p95 tab-to-two-animation-frames (24 actions; includes automation).");
}

async function orientation() {
  const audio=id("orientation-audio"), muted=id("orientation-mute");
  const isMuted=()=>audio.evaluate(node=>node.muted);
  await id("orientation").waitFor();
  const muteButton=await muted.evaluate(el=>el.tagName==="BUTTON");
  const muteKey=muteButton?"Enter":"Space";
  if(await isMuted())await activate(muted,student,muteKey);
  const automatic=await audio.evaluate(el=>!el.paused);
  if(!automatic)await activate(id("orientation-play"));
  await student.waitForFunction(()=>{const a=document.getElementById("orientation-audio");return !a.paused && a.currentTime>Math.min(0.35,a.duration/10) && a.readyState>=2;});
  const source=await audio.evaluate(a=>({src:a.currentSrc,duration:a.duration,
    declared:[a.src,...Array.from(a.querySelectorAll("source"),s=>s.src)].filter(Boolean)}));
  assert.ok(source.declared.includes(source.src),"The browser should play a source declared by the orientation player");
  assert.equal(new URL(source.src).origin,new URL(url).origin);
  assert.ok(Number.isFinite(source.duration)&&source.duration>0,"The recorded welcome should report a positive duration");
  // Decode the asset served to this browser and sample its waveform. A silent placeholder can also advance a media clock.
  const media=await student.evaluate(async src=>{
    const res=await fetch(src);
    const bytes=await res.arrayBuffer();
    const size=bytes.byteLength;
    const context=new OfflineAudioContext(1,1,24000);
    const decoded=await context.decodeAudioData(bytes);
    const channel=decoded.getChannelData(0);
    const energy=[];
    let sum=0,n=0;
    for(let i=0;i<channel.length;i+=37){sum+=channel[i]*channel[i];energy.push(sum);n++;}
    const energyTime=fraction=>Math.max(0,energy.findIndex(total=>total>=fraction*sum))*37/decoded.sampleRate;
    return {status:res.status,type:res.headers.get("content-type"),size,rms:Math.sqrt(sum/n),
      duration:decoded.duration,firstSpeech:energyTime(0.01),lastSpeech:energyTime(0.99)};
  },source.src);
  assert.equal(media.status,200);
  assert.match(media.type,/^audio\//i);
  assert.ok(media.size>1000 && media.rms>0.002,"Expected non-silent recorded audio, decoded "+JSON.stringify(media));
  assert.ok(Math.abs(media.duration-source.duration)<Math.max(0.3,source.duration*0.01),"Media and decoded audio clocks should agree");
  await student.waitForFunction(()=>document.getElementById("orientation-audio").textTracks[0]?.cues?.length);
  const cues=await audio.evaluate(a=>Array.from(a.textTracks[0].cues,c=>({start:c.startTime,end:c.endTime,text:c.text})));
  assert.ok(cues.length>1,"The introduction should have multiple timed caption cues");
  for(const [i,cue] of cues.entries()){
    assert.ok(cue.text.trim() && cue.start>=0 && cue.start<cue.end && cue.end<=source.duration+0.25,"Invalid caption bounds: "+JSON.stringify(cue));
    if(i)assert.ok(cue.start>=cues[i-1].end-0.01,"Overlapping orientation captions");
  }
  assert.ok(cues[0].start<=media.firstSpeech+0.5 && cues.at(-1).end>=media.lastSpeech-0.5,"Caption span should cover the audible narration");
  for (const i of new Set([0,cues.length-1,Math.floor(cues.length/2)])) {
    const cue=cues[i];
    await audio.evaluate((a,time)=>{a.currentTime=time;},cue.start+(cue.end-cue.start)/4);
    await student.waitForFunction(expected=>{
      const a=document.getElementById("orientation-audio"), label=document.getElementById("orientation-caption");
      return !a.seeking && !label.hidden && label.textContent===expected && a.textTracks[0].activeCues[0]?.text===expected;
    },cue.text);
  }
  await activate(id("orientation-play"));
  assert.equal(await audio.evaluate(a=>a.paused),true);
  await activate(id("orientation-restart"));
  const restartAt=await audio.evaluate(a=>a.currentTime);
  assert.ok(restartAt<0.4,"Replay should restart from the beginning");
  await student.waitForFunction(()=>{const a=document.getElementById("orientation-audio");return !a.paused && a.currentTime>0.4;});
  const transcript=id("orientation-transcript");
  await activate(transcript.locator("summary"));
  assert.equal(await transcript.evaluate(details=>details.open),true);
  const visibleTranscript=(await transcript.locator("p").allTextContents()).join(" ");
  const normalize=text=>text.trim().replace(/\s+/g," ");
  assert.match(normalize(visibleTranscript),/^Welcome to Reactor Studio\. This is your water lab\. Start with one question you want your instrument to answer\./);
  assert.match(visibleTranscript,/Before you run the trial, write down what you expect to see\./);
  assert.match(visibleTranscript,/compare your reading with the independent reference\./);
  assert.equal(normalize(cues.map(c=>c.text).join(" ")),normalize(visibleTranscript),"WebVTT captions and transcript must contain the same spoken text");
  await activate(transcript.locator("summary"));
  await activate(muted,student,muteKey);
  assert.equal(await isMuted(),true);
  await activate(id("nav-account"));
  await activate(student.getByRole("button",{name:"Sign out",exact:true}));
  await id("auth-panel").waitFor();
  assert.equal(await id("orientation").isVisible(),false);
  assert.equal(await audio.evaluate(a=>a.paused),true);
  await write(id("username"),"browser-student");
  await write(id("password"),"TransientWaterClass2026");
  await response(student,"login",()=>activate(id("auth-submit")));
  await activate(student.getByRole("button",{name:/Camera level sensor.*Revision 1/i}));
  await id("orientation").waitFor();
  assert.equal(await isMuted(),true,"The student's mute preference must survive sign-out/sign-in");
  assert.equal(await audio.evaluate(a=>a.paused),true);
  short("recorded "+source.duration.toFixed(1)+" s orientation · "+(automatic?"automatic playback":"visible Play fallback")+" · non-silent audio, pause/replay, transcript, and mute retained after sign-in");
}

async function orientationWithoutGesture() {
  const context=await browser.newContext({viewport:narrow});
  try {
    // A preexisting signed-in project can open without a trusted click, for example on a restored tab.
    for (const [action,data] of [
      ["enroll",{username:"restored-session",password:"TransientWaterClass2026",role:"student",classCode:"BROWSER-LAB"}],
      ["create",{title:"Restored portrait project",design:{origin:"distek"},requestId:crypto.randomUUID()}]
    ]) {
      const res=await context.request.post(url+"/api/water/"+action,{headers:{Origin:url},data});
      assert.equal(res.status(),200);
    }
    const page=await context.newPage();
    const cdp=await context.newCDPSession(page);
    await page.goto(url);
    // Playwright's evaluate helpers request user activation in Chromium. This read/dispatch uses the CDP no-gesture mode.
    const activation=await cdp.send("Runtime.evaluate",{userGesture:false,awaitPromise:true,returnByValue:true,expression:
      `new Promise((resolve,reject)=>{const deadline=performance.now()+5000; const timer=setInterval(()=>{
        const project=Array.from(document.querySelectorAll(".list-item")).find(el=>el.textContent.includes("Restored portrait project"));
        if(project){clearInterval(timer);project.click();resolve(navigator.userActivation.hasBeenActive);}
        else if(performance.now()>deadline){clearInterval(timer);reject(Error("Restored project unavailable"));}
      },20);})`});
    assert.equal(activation.result.value,false,"Project opening must have no user gesture in this fixture");
    await expectText(page.locator("#orientation-status"),"Press Play");
    assert.equal(await page.locator("#orientation-audio").evaluate(el=>el.paused),true);
    await activate(page.locator("#orientation-play"),page);
    await page.waitForFunction(()=>document.getElementById("orientation-audio").currentTime>0.3);
    short("native Chromium autoplay denial on an unactivated page, visible Play prompt and real playback after a keyboard gesture");
  } finally {await context.close();}
}

try {
  await enroll(student,"browser-student","student","BROWSER-LAB");
  await startProject(/Distek BIOne/,"Camera level sensor");
  await orientation();
  await fits(student,["scene","save-project","tab-program","enable-b","guide-input"]);
  await trial("I predict the visible waterline will stay at a constant height.","Nominal commissioning",{offline:true});
  assert.equal(await id("reading-a").textContent(),"49 mm");
  await reveal();
  short("360 px student enrollment, first single-region prototype, prediction, offline retry and reference");

  await designTab("program");
  await activate(id("enable-b"),student,"Space");
  await trial("Moving the lamp will shift the stripe. The two reported levels may stay equal.","Shared optical reflection");
  const revealed=await reveal();
  await expectText(id("reading-ref"),"49 mm");
  assert.equal(await id("reading-a").textContent(),"58 mm");
  assert.equal(await id("reading-b").textContent(),"58 mm");
  assert.equal(await id("reading-warn").textContent(),"quiet");
  await tabTo(id("scrub"));
  await student.keyboard.press("End");
  await expectText(id("clock"),"24 s");
  await student.keyboard.press("Home");
  await expectText(id("clock"),"0 s");
  await fits(student,["run-trial","guide-input","feed","reveal-reference","scrub","explanation"]);
  await shot(student,"student-360");
  await student.setViewportSize(desktop);
  await ready(student);
  await fits(student,["scene","feed","guide-input","scrub"]);
  await designTab("program");
  await shot(student,"student-desktop");
  await student.evaluate(()=>scrollTo(0,0));
  await student.screenshot({path:resolve(output,"student-desktop-viewport.png")});
  const preOrbit=await id("scene").screenshot();
  await activate(id("orbit-left"));
  await ready(student);
  assert.ok(!preOrbit.equals(await id("scene").screenshot()),"Orbit button must change the 3D view");
  await activate(id("view-reset"));
  const hardware=await id("scene").evaluate(canvas=>{
    const gl=canvas.getContext("webgl");
    const ext=gl?.getExtension("WEBGL_debug_renderer_info");
    return {gl:!!gl,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):"not exposed"};
  });
  console.log("Environment",JSON.stringify({browser:"Chromium "+browser.version(),platform:platform(),arch:arch(),cpu:cpus()[0]?.model,...hardware,viewports:[narrow,desktop]}));
  await interactiveTimings();
  await activate(id("view-reset"));
  short("58/58/49 mm missed warning, desktop 3D orbit, keyboard replay, 360 px and desktop screenshots");
  await student.setViewportSize(narrow);
  await write(id("guide-input"),"Why is my sensor wrong?");
  await response(student,"guide",()=>student.keyboard.press("Enter"));
  await expectText(id("guide-log"),"Why is my sensor wrong?");
  await write(id("explanation"),"Both regions returned 58 mm while the sight glass read 49 mm. Agreement missed a 9 mm error. I would compare their selected marks at fixed fill.");
  const submission=await response(student,"submit",()=>activate(id("submit-trial")));
  assert.ok(submission.submission.id);
  await student.getByRole("dialog",{name:"Trial submitted"}).waitFor();
  await student.keyboard.press("Escape");
  await designTab("assembly");
  await write(id("pose"),"7");
  await student.keyboard.press("Tab");
  await activate(id("save-project"));
  await expectText(id("save-project"),"Saved");
  const revision=Number((await id("save-project").textContent()).match(/r(\d+)/)?.[1]);
  assert.ok(revision>revealed.revision,"Editable copy should have a later revision than the submitted run");
  await activate(id("nav-notebook"));
  await activate(student.getByRole("button",{name:"Compare two trials"}));
  const comparison=student.getByRole("dialog",{name:"Compare recorded trials"});
  await activate(comparison.getByRole("button",{name:"Compare",exact:true}));
  const aRow=comparison.getByRole("row",{name:/Region A \(mm\)/});
  await expectText(aRow,"58");
  await expectText(aRow,"49");
  await tabTo(comparison.getByLabel("Compare at time"));
  await student.keyboard.press("End");
  await expectText(comparison,"Aligned time · 24 s");
  await student.keyboard.press("Escape");
  await enroll(teacher,"browser-instructor","instructor","BROWSER-REVIEW");
  const record=teacher.getByRole("button",{name:/Camera level sensor.*browser-student/i});
  await activate(record,teacher);
  await expectText(teacher.locator("#crumb"),"Frozen submission");
  await expectText(teacher.locator("#reading-ref"),"49 mm");
  await expectText(teacher.locator("#reading-a"),"58 mm");
  assert.equal(await teacher.locator("#design-panel").isVisible(),false);
  await expectText(teacher.locator("#replay-info"),String(revealed.revision));
  assert.equal(await teacher.locator("#orientation").isVisible(),false);
  assert.equal(await teacher.locator("#orientation-audio").evaluate(a=>a.paused),true);
  await shot(teacher,"instructor-desktop");
  await activate(teacher.locator("#review-action"),teacher);
  const review=teacher.getByRole("dialog",{name:"Review evidence"});
  const feedback="Your observation distinguishes agreement from accuracy. Your next experiment holds fill fixed.";
  await write(review.getByLabel("Feedback and evidence for your assessment"),feedback,teacher);
  await response(teacher,"review",()=>activate(review.getByRole("button",{name:"Save review"}),teacher));
  await expectText(review,feedback);
  short("student guide, submitted r"+revealed.revision+", numeric pose edit saved at r"+revision+", instructor replay and feedback");

  await activate(id("nav-projects"));
  await startProject(/Cytiva XDR-10/,"Temperature transfer","Water-temperature controller");
  await designTab("assembly");
  await write(id("vessel-diameter"),"215");
  await student.keyboard.press("Tab");
  await activate(id("profile-info"));
  const card=student.getByRole("dialog");
  await expectText(card,"Modified geometry · 215 mm");
  await expectText(card,"calibration check");
  await student.keyboard.press("Escape");
  await designTab("program");
  await activate(id("code-mode"));
  await write(id("code-src"),"heater = thermostat(24.9, 0.1)");
  await student.keyboard.press("Tab");
  const thermal=await trial("I expect the heater to switch off when the probe becomes unavailable.","Thermometer fault");
  assert.ok(thermal.frames.some(f=>f.heaterDuty===1));
  await tabTo(id("scrub"));
  await student.keyboard.press("End");
  await expectText(id("reading-temp"),"Unavailable");
  await expectText(id("reading-power"),"0 W");
  await student.setViewportSize(desktop);
  await ready(student);
  await student.evaluate(()=>scrollTo(0,0));
  await student.screenshot({path:resolve(output,"cytiva-desktop-viewport.png")});
  await student.setViewportSize(narrow);
  short("Cytiva fork, learner-authored code, probe fault and zero applied heater power");

  await activate(id("nav-projects"));
  await startProject(/Original design/,"Original optical instrument");
  await designTab("assembly");
  const parts=student.locator("#ports input");
  assert.equal(await parts.count(),6);
  assert.equal(await student.locator("#ports input:checked").count(),0);
  for(const label of ["Water vessel","Mount","External camera","Temperature probe","Heater"]){
    await activate(student.getByRole("checkbox",{name:label,exact:true}),student,"Space");
  }
  await write(id("vessel-diameter"),"150");
  await student.keyboard.press("Tab");
  await activate(id("nav-projects"));
  await activate(student.getByRole("button",{name:/Original optical instrument/}));
  await designTab("assembly");
  assert.equal(await student.locator("#ports input:checked").count(),5);
  assert.equal(await id("vessel-diameter").inputValue(),"150");
  await designTab("experiment");
  const prediction="With this fill, the edge should stay at the same row when the light moves.";
  await write(id("prediction"),prediction);
  const refused=student.waitForResponse(r=>new URL(r.url()).pathname==="/api/water/run");
  await activate(id("run-trial"));
  const preflight=await refused;
  assert.ok([400,422].includes(preflight.status()));
  await expectText(id("notice"),"connected");
  await designTab("assembly");
  await activate(student.getByRole("checkbox",{name:"Instrument connections"}),student,"Space");
  await designTab("program");
  await activate(id("code-mode"));
  const authored="A = edge(0.3)\nB = bright(0.7)";
  await write(id("code-src"),authored);
  await activate(id("blocks-mode"));
  assert.equal(await id("enable-b").isChecked(),true);
  assert.equal(await id("enable-warning").isChecked(),false);
  assert.equal(await student.locator('[data-field="featureB"]').inputValue(),"bright");
  await activate(id("code-mode"));
  assert.equal(await id("code-src").inputValue(),authored);
  const original=await trial(prediction,"Nominal commissioning");
  assert.equal(original.frames[0].regionA_mm,57);
  await reveal();
  await expectText(id("reading-ref"),"56.6 mm");
  short("blank draft save/resume, missing connection preflight, completed 150 mm cylinder and independent reveal");
  await orientationWithoutGesture();
  assert.deepEqual(errors,[]);
  await rm(resolve(output,"failure.png"),{force:true});
} catch(error) {
  const status=await student.locator("#notice").textContent().catch(()=>"");
  console.error("Student status:",status);
  await shot(student,"failure").catch(()=>{});
  throw error;
} finally {
  await browser.close();
  await new Promise(done=>server.close(done));
}
