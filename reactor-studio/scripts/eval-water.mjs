import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ENGINE_VERSION, PROFILES, compareReadings, compileProgram, defaultCode, exchangeStores, heatStep,
  levelAtVolume, mountFit, readRegion, renderCamera, runWater, thermostat, transferVolume, validateDesign
} from "../server/water-engine.mjs";

const {fixtures} = JSON.parse(readFileSync(new URL("../../specifications/reactor-studio-evals.json", import.meta.url)));
const dual = {regionA: 0.3, regionB: 0.7, threshold_mm: 5};
const seed = "water-fixture-v1";
const defaults = validateDesign(dual);
let passed = 0;
function check(id, name, evaluate) {
  try {
    const evidence = evaluate();
    passed++;
    console.log(`PASS ${id} ${name} — ${evidence}`);
  } catch (error) {
    console.error(`FAIL ${id} ${name}`, error.message);
    process.exitCode = 1;
  }
}
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance, `Got ${actual}, expected ${expected} ± ${tolerance}`);
}
function run(design = dual, options = {}) {
  return runWater(design, {seed, ...options});
}

check("D01", "volume, level and clipped flows", () => {
  const f = fixtures.conservation;
  const area_mm2 = f.area_m2 * 1e6;
  const cylinder = validateDesign({origin:"blank", vesselDiameter_mm:2*Math.sqrt(area_mm2/Math.PI)}, {draft:true});
  for (const dt of [1, 0.5]) {
    let volume = f.initialVolume_L;
    const initialHeight = levelAtVolume(cylinder, volume);
    for (let t=0; t<f.duration_s; t+=dt) {
      volume = transferVolume(volume, (f.inflow_L_per_min-f.outflow_L_per_min)*dt/60, 2).volume_L;
    }
    near(volume, f.expectedVolume_L, 0.001);
    near(levelAtVolume(cylinder, volume)-initialHeight, f.expectedHeightRise_mm, 0.1);
  }
  assert.deepEqual(transferVolume(1,2,2), {volume_L:2, moved_L:1, spill_L:1, unservedOut_L:0});
  assert.deepEqual(transferVolume(1,-2,2), {volume_L:0, moved_L:-1, spill_L:0, unservedOut_L:1});
  const headspace=run({origin:"distek",fill_L:2},{intervention:{type:"fill",time_s:1,value:1.5}});
  near(headspace.events[0].moved_L,1);
  near(headspace.events[0].spill_L,0.5);
  assert.equal(validateDesign({origin:"cytiva",fill_L:10}).fill_L,10);
  return "1.300 L and 30.0 mm at 1 s and 0.5 s steps; full and empty accounting closed";
});

check("D02", "insulated water and closed tracer exchange", () => {
  const f = fixtures.heating;
  for (const dt of [1, 0.5]) {
    let state = {water_C:20, wall_C:20};
    let tracerA = 0, tracerB = 1;
    for (let t=0; t<f.duration_s; t+=dt) {
      state = heatStep(state,f.waterMass_kg,dt,f.heater_W,{wallCapacity:0,loss_W_per_K:0});
      const previousGap = tracerB-tracerA;
      [tracerA,tracerB] = exchangeStores(tracerA,tracerB,1,1,0.1,dt);
      near(tracerA+tracerB, 1);
      assert.ok(tracerB >= tracerA && tracerB-tracerA <= previousGap);
    }
    near(state.water_C-20, f.expectedRise_K, 0.01);
    near(tracerA, 0.5, 0.0001);
  }
  return "+1.000 K and tracer fraction 0.500 at both timesteps";
});

check("D06", "calibration from image marks and parity on held-out fill", () => {
  const a = {center:0.3, feature:"edge"};
  const detect = (height, calibration) => readRegion(renderCamera({level_mm:height}), a, calibration);
  const row1 = detect(20, defaults.calibration).row;
  const row2 = detect(80, defaults.calibration).row;
  const calibration = {row1, row2, height1_mm:20, height2_mm:80};
  near(detect(50, calibration).height_mm, 50, 1);
  assert.ok(row1 > detect(50, calibration).row && row2 < detect(50, calibration).row);
  const blocks = {...dual, calibration};
  const code = {...blocks, editor:"code", code:defaultCode("camera", blocks)};
  assert.deepEqual(run(blocks), run(code));
  const brightBlocks = {...blocks, feature:"bright"};
  assert.deepEqual(run(brightBlocks),run({...brightBlocks,editor:"code",code:defaultCode("camera",brightBlocks)}));
  for (const compareEnabled of [true,false]) {
    const mixed={...blocks,featureB:"bright",compareEnabled};
    const source=defaultCode("camera",mixed);
    assert.ok(source.includes("B = bright("));
    assert.equal(source.includes("warn"),compareEnabled);
    const mixedRun=run(mixed,{scenario:"glare"});
    assert.deepEqual(mixedRun,run({...mixed,editor:"code",code:source},{scenario:"glare"}));
    assert.equal(mixedRun.frames[0].warning,compareEnabled?"alert":"quiet");
  }
  return `calibration rows ${row1}/${row2}, unseen midpoint 50 mm, edge and bright estimators equal across editors`;
});

check("D06", "four warning outcomes and threshold boundaries", () => {
  const f = fixtures.camera;
  const counts = {truePositive:0,falsePositive:0,falseNegative:0,trueNegative:0};
  for (const row of [...f.cases,...f.boundaryCases]) {
    const alert = compareReadings(row.A,row.B,5,true) === "alert";
    assert.equal(alert,row.expectedWarning);
    const inaccurate = Math.abs(row.A-row.reference)>3;
    assert.equal(inaccurate,row.inaccurate);
    if (!row.id) continue;
    if (alert) counts[inaccurate ? "truePositive" : "falsePositive"]++;
    else counts[inaccurate ? "falseNegative" : "trueNegative"]++;
  }
  for (const key of Object.keys(counts)) assert.equal(counts[key], f.expectedOnFourCases[key]);
  const normal=run(), leftGlare=run(dual,{scenario:"glare"}), both=run(dual,{scenario:"lamp"});
  const rightGlare=run({...dual,regionA:0.7,regionB:0.3},{scenario:"glare"});
  assert.deepEqual([normal,leftGlare,rightGlare,both].map(r=>[r.frames[0].regionA_mm,r.frames[0].regionB_mm,r.frames[0].warning]),
    [[49,49,"quiet"],[58,49,"alert"],[49,58,"alert"],[58,58,"quiet"]]);
  const before=both.frames[0], after=both.frames.at(-1);
  assert.notEqual(after.camera.pixels,before.camera.pixels);
  assert.deepEqual(after.camera.marks,before.camera.marks);
  assert.equal(Math.round(both.references[0].level_mm),49);
  return "TP 1/2, FN 1/2, FP 1/2, TN 1/2; recall 0.50, false-alarm rate 0.50; 4/4 outcomes also produced by image processing";
});

check("D07", "fabrication, service and a real fill change", () => {
  near(mountFit(defaults.mount).fit_mm,0.2);
  const tight = {...defaults.mount,stock_mm:3.4};
  near(mountFit(tight).fit_mm,-0.2);
  assert.equal(mountFit(tight).removable,false);
  const intervention = {time_s:8,type:"service"};
  const drifting = run(dual,{scenario:"drift"});
  const repaired = run(dual,{scenario:"drift",intervention});
  const obstructed = run({...dual,mount:{...defaults.mount,clearance_mm:-1}},{scenario:"drift",intervention});
  assert.equal(obstructed.events[0].status,"blocked");
  assert.deepEqual(obstructed.frames,drifting.frames);
  assert.equal(repaired.events[0].status,"applied");
  assert.deepEqual(repaired.references,drifting.references);
  assert.equal(repaired.frames.at(-1).regionA_mm,49);
  assert.notEqual(repaired.frames.at(-1).regionA_mm,drifting.frames.at(-1).regionA_mm);
  const healthy = run(dual,{scenario:"fill"}), serviced = run(dual,{scenario:"fill",intervention});
  assert.deepEqual(healthy.frames,serviced.frames);
  assert.ok(healthy.references.at(-1).level_mm > healthy.references[0].level_mm + 8);
  return "+0.2 / −0.2 mm slot fit; blocked service preserves drift, successful service restores 49 mm; genuine fill rise unaffected";
});

check("D11", "thermostat, missing samples and insulated switch-off", () => {
  const f = fixtures.thermalControl, thermostatTest = f.thermostat;
  let duty = thermostatTest.initialDuty;
  assert.deepEqual(thermostatTest.samples_C.map(value=>duty=thermostat(value,duty,25,0.2)),thermostatTest.expectedDuty);
  const ex=f.insulatedExchange, temperatures=[];
  for (const row of ex.runs) {
    const mass=row.waterMass_kg;
    let state={water_C:ex.initialWater_C,wall_C:ex.initialWall_C};
    // The arbitrary energy datum is 0 °C. Temperature differences have the same magnitude in K.
    const energy = s=>mass*ex.waterSpecificHeat_J_per_kg_K*s.water_C + ex.wallHeatCapacity_J_per_K*s.wall_C;
    const energy0=energy(state);
    for(let t=0;t<ex.duration_s;t++){
      state=heatStep(state,mass,1,ex.appliedPower_W,{loss_W_per_K:0,
        wallCapacity:ex.wallHeatCapacity_J_per_K,conductance:ex.wallToWaterConductance_W_per_K});
    }
    near(state.water_C,row.expectedWater_C,ex.absTolerance_C);
    near(energy(state)/energy0,1,0.001);
    temperatures.push(state.water_C.toFixed(3));
  }
  const blocks={instrument:"temperature",target_C:24.9,band_C:0.1};
  const coded={...blocks,editor:"code",code:defaultCode("temperature",blocks)};
  assert.deepEqual(run(blocks),run(coded));
  const badProbe=run(coded,{scenario:"probe-fault",intervention:{time_s:17,type:"service"}});
  assert.equal(badProbe.frames[12].temperature_C,null);
  assert.equal(badProbe.frames[12].heaterDuty,0);
  assert.ok(Number.isFinite(badProbe.frames[17].temperature_C));
  return `duties 1,1,0,0,1,0; water ${temperatures.join(" and ")} °C after switch-off; fault and service verified`;
});

check("D12", "advisory mute, actuator permissions and independent manual intervention", () => {
  for(const [design,scenario] of [[dual,"normal"],[dual,"glare"],[{...dual,regionA:0.7,regionB:0.3},"glare"],[dual,"lamp"],[dual,"occluded"]]){
    const intervention={time_s:7,type:"fill",value:0.15};
    const enabled=run(design,{scenario,intervention});
    const muted=run(design,{scenario,intervention,advisoryMuted:true});
    const commands=result=>result.frames.map(frame=>[frame.time_s,frame.temperature_C,frame.heaterDuty,frame.appliedPower_W,frame.pumpDelta_L,frame.valveDuty]);
    assert.deepEqual(commands(enabled),commands(muted));
    assert.deepEqual(enabled.events,muted.events);
    near(enabled.events[0].moved_L,0.15);
    assert.deepEqual(enabled.references,muted.references);
    assert.ok(muted.frames.every(frame=>frame.warning!=="alert"));
    if(scenario==="occluded"){
      assert.ok(enabled.frames.every(f=>f.regionA_mm===null && f.regionB_mm===null && f.warning==="unknown" && f.measurement_status==="unavailable"));
    }
  }
  for (const actor of ["pump","valve","heater"]) {
    assert.throws(()=>run({instrument:"camera",editor:"code",code:`A = edge(0.3)\n${actor} = difference(5)`}));
    assert.throws(()=>run({instrument:"camera",connections:[{from:"warn",to:actor}]}));
    assert.throws(()=>run({instrument:"camera",outputs:[actor]}));
  }
  return "five conditions × two modes; actuator traces and manual event identical; nine invalid program/graph imports rejected";
});

check("A02", "bounded interpretation, parity, reproducibility and private-state separation", () => {
  for (const code of ["A = edge(0.3)".repeat(1000), "while(true){}", "A = edge(1.1)", "warn = difference(5)", "A = edge(0.3)\nA = bright(0.7)"]) {
    assert.throws(()=>compileProgram("camera",code));
  }
  assert.throws(()=>run(dual,{duration_s:100000}));
  assert.throws(()=>run(dual,{dt_s:1e-8}));
  assert.throws(()=>run(dual,{interventions:Array.from({length:17},()=>({type:"fill",value:0.1}))}));
  const normal=run(),fill=run(dual,{scenario:"fill"});
  assert.deepEqual(normal.frames.slice(0,12),fill.frames.slice(0,12));
  assert.deepEqual(normal,run());
  assert.notEqual(normal.frames[0].camera.pixels,run(dual,{seed:"water-fixture-v2"}).frames[0].camera.pixels);
  const publicPayload={frames:normal.frames,events:normal.events};
  assert.doesNotMatch(JSON.stringify(publicPayload),/"(?:scenario|seed|reference|level_mm|water_C|wall_C|surfaceRow|seamRow|drift_mm)"\s*:/);
  const publicFrame=normal.frames[0];
  const raw={width:publicFrame.camera.width,height:publicFrame.camera.height,pixels:Buffer.from(publicFrame.camera.pixels,"base64")};
  assert.equal(raw.pixels.length,raw.width*raw.height);
  assert.equal(readRegion(raw,{center:dual.regionA,feature:"edge"},defaults.calibration).height_mm,publicFrame.regionA_mm);
  // The display pass samples stored frames, independent of solver order, tick count and sample timestamps.
  function replay(result,fps){
    const seen=[];
    let index=-1;
    const end=result.frames.at(-1).time_s;
    for(let t=0;t<=end*fps;t++){
      const i=Math.floor(t/fps);
      if(index!==i)seen.push(result.frames[i]);
      index=i;
    }
    return seen;
  }
  assert.deepEqual(replay(normal,24),replay(normal,60));
  return "12 identical visible samples before a withheld event, identical rerun, distinct noise seed, bounded programs and passive 24/60 Hz replay";
});

check("U02/D09", "blank preflight, editable geometry and profile transfer (engine component)", () => {
  const blank=validateDesign({origin:"blank"},{draft:true});
  assert.ok(Object.values(blank.assembly).every(v=>v===false));
  assert.throws(()=>run(blank),/Finish the assembly/);
  const built={...blank,assembly:Object.fromEntries(Object.keys(blank.assembly).map(k=>[k,true]))};
  assert.throws(()=>run({...built,assembly:{...built.assembly,connected:false}}),/connected/);
  assert.deepEqual(run(built),run({...built,editor:"code"}));
  const a=run(), b=run({origin:"cytiva",...dual});
  assert.notEqual(a.frames[0].camera.pixels,b.frames[0].camera.pixels);
  assert.notEqual(a.references[0].level_mm,b.references[0].level_mm);
  assert.notEqual(a.frames[0].regionA_mm,run({...dual,cameraHeight_mm:5}).frames[0].regionA_mm);
  assert.notEqual(b.references[0].level_mm,run({origin:"cytiva",...dual,vesselDiameter_mm:215}).references[0].level_mm);
  assert.ok(Object.isFrozen(PROFILES.distek) && Object.isFrozen(PROFILES.cytiva));
  assert.equal(PROFILES.blank.revision,null);
  return "original, glass and bag dimensions alter rendered measurements; editable originals require every connection";
});

console.log(`${ENGINE_VERSION} — ${passed}/9 engine checks passed. Empirical device/optics qualification D03/D10 requires physical sessions.`);
