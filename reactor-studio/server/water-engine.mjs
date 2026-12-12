// Synthetic teaching profiles. Physical qualification is tracked independently of these fixtures.
import { Buffer } from "node:buffer";

export const ENGINE_VERSION = "water-lab/1.0.0";
export const PROFILES = Object.freeze({
  distek: Object.freeze({ name: "Distek BIOne 1250 · 2 L glass", revision: "distek-glass-2l/1", diameter_mm: 130, height_mm: 250, min_L: 0.95, max_L: 2, defaultFill_L: 1.35, datumVolume_L: 0.7, bottomDepth_mm: 16, heater_W: 165 }),
  cytiva: Object.freeze({ name: "Cytiva Xcellerex XDR-10 · Pro 29041068", revision: "xdr10-pro/1", diameter_mm: 203.2, height_mm: 305, min_L: 4.5, max_L: 10, defaultFill_L: 7, datumVolume_L: 4.5, bottomDepth_mm: 0, heater_W: 300 }),
  blank: Object.freeze({ name: "Original design", revision: null, diameter_mm: 130, height_mm: 250, min_L: 0.1, max_L: 3.31, defaultFill_L: 1, datumVolume_L: 0, bottomDepth_mm: 0, heater_W: 150 })
});
const WIDTH = 96, HEIGHT = 96, WATER_CP = 4180;
const bound = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const rounded = (x, places = 3) => Number(x.toFixed(places));
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

// The actual internal capacity bounds a manual pour, independently of the template's initial working range.
function vesselCapacity(origin, diameter_mm, height_mm) {
  const radius = diameter_mm / 2;
  const crossSection = Math.PI * radius * radius;
  if (origin === "blank") return crossSection * height_mm / 1e6;
  if (origin === "cytiva") return crossSection * height_mm * 1.015 / 1e6;
  const capDepth = PROFILES.distek.bottomDepth_mm;
  const geometricVolume = (r, h) => Math.PI * (r*r*(h-capDepth) + capDepth*(3*r*r+capDepth*capDepth)/6);
  // Published glass capacity is 3 L. Scale that total by the authored internal shape for a modified glass vessel.
  return 3 * geometricVolume(radius, height_mm) /
    geometricVolume(PROFILES.distek.diameter_mm/2, PROFILES.distek.height_mm);
}

function number(value, fallback, lo, hi, label) {
  const n = value === undefined ? fallback : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < lo || n > hi) throw new Error(`${label} must be a number between ${lo} and ${hi}.`);
  return n;
}
function choice(value, fallback, allowed, label) {
  const v = value ?? fallback;
  if (!allowed.includes(v)) throw new Error(`Unknown ${label}.`);
  return v;
}

export function mountFit(mount) {
  const finishedSlot_mm = mount.slot_mm + mount.kerf_mm;
  const fit_mm = rounded(finishedSlot_mm - mount.stock_mm);
  return { finishedSlot_mm: rounded(finishedSlot_mm), fit_mm, removable: fit_mm >= 0 && mount.clearance_mm >= 0 };
}

export function defaultCode(instrument, design = {}) {
  if (instrument === "temperature") return `heater = thermostat(${design.target_C ?? 25}, ${design.band_C ?? 0.2})`;
  const lines = [`A = ${design.feature ?? "edge"}(${design.regionA ?? 0.3})`];
  if (design.regionB != null) {
    lines.push(`B = ${design.featureB ?? design.feature ?? "edge"}(${design.regionB})`);
    if (design.compareEnabled !== false) lines.push(`warn = difference(${design.threshold_mm ?? 5})`);
  }
  return lines.join("\n");
}

// Fixed-size, typed expressions. No global name resolution, indexing, loops, calls to host functions or allocation.
export function compileProgram(instrument, source) {
  if (typeof source !== "string" || source.length > 1024) throw new Error("Use at most 1024 characters for an instrument rule.");
  const lines = source.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (instrument === "temperature") {
    const match = lines[0]?.match(/^heater\s*=\s*thermostat\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/);
    if (lines.length !== 1 || !match) throw new Error("Use heater = thermostat(target, half_band).");
    return { target_C: number(+match[1], 25, 15, 50, "Target"), band_C: number(+match[2], 0.2, 0.05, 5, "Half-band") };
  }
  if (!lines.length || lines.length > 3) throw new Error("Define A and optionally B and warn.");
  const program = { A: null, B: null, threshold_mm: null };
  for (const line of lines) {
    const roi = line.match(/^([AB])\s*=\s*(edge|bright)\(\s*([\d.]+)\s*\)$/);
    if (roi && !program[roi[1]]) {
      program[roi[1]] = { feature: roi[2], center: number(+roi[3], 0.3, 0.05, 0.95, "Region center") };
      continue;
    }
    const warn = line.match(/^warn\s*=\s*difference\(\s*([\d.]+)\s*\)$/);
    if (warn && program.threshold_mm === null) {
      program.threshold_mm = number(+warn[1], 5, 0, 100, "Warning threshold");
      continue;
    }
    throw new Error("Camera rules support A/B = edge(center) or bright(center) and warn = difference(mm).");
  }
  if (!program.A || (program.threshold_mm !== null && !program.B)) throw new Error("The camera needs region A. A difference warning also needs region B.");
  return program;
}

export function validateDesign(input, { draft = false } = {}) {
  if (!isObject(input)) throw new Error("Expected an editable water-lab design.");
  const origin = choice(input.origin, "distek", Object.keys(PROFILES), "design origin");
  const p = PROFILES[origin];
  const instrument = choice(input.instrument, "camera", ["camera","temperature"], "instrument");
  const editor = choice(input.editor, "blocks", ["blocks","code"], "editor");
  const v = (key, fallback, lo, hi) => number(input[key], fallback, lo, hi, key);
  const diameter = v("vesselDiameter_mm", p.diameter_mm, 50, 350);
  const height = v("vesselHeight_mm", p.height_mm, 80, 500);
  const capacity = vesselCapacity(origin, diameter, height);
  const maxFill = origin === "blank" ? capacity : Math.min(p.max_L, capacity);
  const minFill = Math.min(p.min_L, maxFill);
  const fit = input.mount ?? {}, calibration = input.calibration ?? {};
  if (!isObject(fit) || !isObject(calibration)) throw new Error("Mount and calibration must be records.");
  if (input.compareEnabled != null && typeof input.compareEnabled !== "boolean") throw new Error("The comparison switch must be true or false.");
  const design = {
    origin, instrument, editor, vesselDiameter_mm: diameter, vesselHeight_mm: height,
    fill_L: v("fill_L", Math.min(p.defaultFill_L,maxFill), minFill, maxFill),
    lamp: v("lamp",50,0,100), cameraHeight_mm: v("cameraHeight_mm",0,-150,300),
    regionA: v("regionA",0.3,0.05,0.95), regionB: input.regionB == null ? null : v("regionB",0.7,0.05,0.95),
    feature: choice(input.feature,"edge",["edge","bright"],"feature detector"),
    featureB: input.featureB == null ? null : choice(input.featureB,null,["edge","bright"],"region B detector"),
    compareEnabled: input.compareEnabled ?? true,
    threshold_mm:v("threshold_mm",5,0,100),target_C:v("target_C",25,15,50),band_C:v("band_C",0.2,0.05,5),
    mount: {
      stock_mm:number(fit.stock_mm,3,1,20,"Stock thickness"),slot_mm:number(fit.slot_mm,3.05,1,20,"Slot width"),
      kerf_mm:number(fit.kerf_mm,0.15,0,2,"Kerf"),clearance_mm:number(fit.clearance_mm,12,-20,100,"Removal clearance")
    },
    calibration: {
      row1:number(calibration.row1,75,0,95,"First pixel"),height1_mm:number(calibration.height1_mm,20,-300,600,"First height"),
      row2:number(calibration.row2,15,0,95,"Second pixel"),height2_mm:number(calibration.height2_mm,80,-300,600,"Second height")
    },
    assembly: {}
  };
  // The interpreter also constrains channel access. Reject attempted imported graphs instead of ignoring their wiring.
  if (["outputs","connections","cameraOutput","actuators","commands","pump","valve"].some(k => Object.hasOwn(input,k))) throw new Error("Unsupported actuator wiring. The water camera has advisory output only.");
  for (const key of ["vessel","mount","camera","probe","heater","connected"]) {
    const value = input.assembly?.[key] ?? (origin !== "blank");
    if (typeof value !== "boolean") throw new Error("Assembly switches must be true or false.");
    design.assembly[key] = value;
  }
  const incomplete = Object.keys(design.assembly).filter(k => !design.assembly[k]);
  if (!draft && incomplete.length) throw new Error(`Finish the assembly: ${incomplete.join(", ")}.`);
  if (!draft && (design.calibration.row1===design.calibration.row2 || design.calibration.height1_mm===design.calibration.height2_mm)) throw new Error("Choose two different rows and heights for calibration.");
  design.code = input.code ?? defaultCode(instrument, design);
  if (typeof design.code !== "string" || design.code.length > 1024) throw new Error("Rule is too large.");
  if (editor === "code" && !draft) compileProgram(instrument,design.code);
  return design;
}

export function transferVolume(volume_L, requested_L, capacity_L) {
  const next = bound(volume_L + requested_L, 0, capacity_L);
  const moved = next - volume_L;
  return { volume_L:next, moved_L:moved, spill_L:Math.max(0, volume_L+requested_L-capacity_L), unservedOut_L:Math.max(0,-(volume_L+requested_L)) };
}

// Exact relaxation of two well-mixed stores with a conserved, capacity-weighted mean.
export function exchangeStores(a, b, capacityA, capacityB, conductance, dt) {
  const total = capacityA + capacityB;
  const differenceMoved = (b-a) * -Math.expm1(-conductance * (1/capacityA+1/capacityB) * dt);
  return [a + capacityB/total*differenceMoved, b - capacityA/total*differenceMoved];
}

export function heatStep({water_C,wall_C}, mass_kg, dt, power_W, {wallCapacity=418, conductance=41.8, ambient_C=22, loss_W_per_K=1.2}={}) {
  const waterCapacity = mass_kg * WATER_CP;
  if (wallCapacity === 0) return {water_C:water_C + (power_W - loss_W_per_K*(water_C-ambient_C))*dt/waterCapacity,wall_C:water_C};
  const net = power_W - loss_W_per_K * (wall_C - ambient_C);
  const halfPulse = 0.5*net*dt/wallCapacity;
  const [water,wall] = exchangeStores(water_C,wall_C+halfPulse,waterCapacity,wallCapacity,conductance,dt);
  return {water_C:water,wall_C:wall+halfPulse};
}

export function thermostat(sample_C, prior, target, halfBand) {
  if (!Number.isFinite(sample_C)) return 0;
  if (sample_C <= target-halfBand) return 1;
  if (sample_C >= target+halfBand) return 0;
  return prior;
}

function heightFromBottom(design, litres) {
  const r=design.vesselDiameter_mm/2, area=Math.PI*r*r, volume=litres*1e6;
  const bottom=PROFILES[design.origin].bottomDepth_mm;
  if (bottom===0) {
    if (design.origin!=="cytiva") return volume/area;
    // Synthetic 3% taper represents a filled bag in a rigid cylindrical holder.
    const slope=0.03/design.vesselHeight_mm;
    return 2*volume/area/(Math.sqrt(1+2*slope*volume/area)+1);
  }
  const radius=(r*r+bottom*bottom)/(2*bottom);
  const capVolume=h=>Math.PI*h*h*(radius-h/3);
  if (volume>=capVolume(bottom)) return bottom+(volume-capVolume(bottom))/area;
  let low=0,high=bottom;
  for(let i=0;i<32;i++){const h=(low+high)/2;if(capVolume(h)>volume)high=h;else low=h;}
  return (low+high)/2;
}

export function levelAtVolume(design, litres) {
  return heightFromBottom(design,litres)-heightFromBottom(design,PROFILES[design.origin].datumVolume_L);
}

export function renderCamera({level_mm,cameraHeight_mm=0,lamp=50,origin="distek",blocked=false,reflection=false,drift_mm=0,noise=0}) {
  const pixels = new Uint8Array(WIDTH*HEIGHT);
  const surfaceRow=Math.round(HEIGHT-1-level_mm+cameraHeight_mm+drift_mm);
  const seamRow=Math.round(HEIGHT-1-58+cameraHeight_mm+drift_mm);
  const stripe=8+Math.round(lamp*0.76);
  for(let y=0;y<HEIGHT;y++){
    const wallHeight = HEIGHT-1-y+cameraHeight_mm;
    for(let x=0;x<WIDTH;x++){
      const glass=x>=4&&x<WIDTH-4;
      const aperture=origin!=="cytiva"||(x>=12&&x<=83&&wallHeight>=10&&wallHeight<=90);
      const visible=glass&&aperture&&!blocked;
      let intensity=visible?(y>surfaceRow?107:78):45;
      if(visible){
        const reflected = reflection === true || (reflection === "local" && x < WIDTH*(0.25 + lamp/200));
        intensity+=Math.round(13*Math.cos((x-WIDTH/2)/WIDTH*3));
        if(y===surfaceRow)intensity+=reflected?34:105;
        if(y===surfaceRow+1)intensity+=14;
        if(reflected&&y===seamRow)intensity+=131;
        intensity+=Math.max(0,24-5*Math.abs(x-stripe));
        if(origin==="cytiva")intensity+=Math.round(8*Math.cos(x/5+y/16));
        intensity+=(x*17+y*31+noise)%5;
      }
      pixels[y*WIDTH+x]=bound(intensity,0,255);
    }
  }
  return {width:WIDTH,height:HEIGHT,pixels};
}

export function readRegion(image, region, calibration) {
  if(!region) return {range:null,row:null,height_mm:null};
  const center=Math.round(region.center*(image.width-1));
  const lo=bound(center-4,0,image.width-1),hi=bound(center+5,lo+1,image.width);
  let best=-Infinity,bestRow=null,previous=null;
  for(let y=0;y<image.height;y++){
    let sum=0;
    for(let x=lo;x<hi;x++)sum+=image.pixels[y*image.width+x];
    const mean=sum/(hi-lo);
    // Broad aperture edges are dark; require a bright narrow feature rather than mistaking the white holder for liquid.
    if(previous!==null&&mean>126){
      const strength=region.feature==="bright"?mean:mean-previous;
      if(strength>best){best=strength;bestRow=y;}
    }
    previous=mean;
  }
  const valid=bestRow!==null&&best>=(region.feature==="bright"?152:24);
  const mmPerRow=(calibration.height2_mm-calibration.height1_mm)/(calibration.row2-calibration.row1);
  return {range:[lo,hi],row:valid?bestRow:null,height_mm:valid?rounded(calibration.height1_mm+(bestRow-calibration.row1)*mmPerRow):null};
}

export function compareReadings(a,b,threshold,hasB) {
  if(a===null || (hasB&&b===null))return "unknown";
  return hasB&&threshold!==null&&Math.abs(a-b)>threshold?"alert":"quiet";
}

function cleanEvents(options,duration) {
  const list=options.interventions??(isObject(options.intervention)?[options.intervention]:[]);
  if(!Array.isArray(list)||list.length>16)throw new Error("A trial supports up to 16 manual interventions.");
  return list.map(item=>{
    if(!isObject(item))throw new Error("Invalid manual intervention.");
    const type=choice(item.type,undefined,["fill","lamp","service"],"intervention");
    const time=number(item.time_s,8,0,duration,"Intervention time");
    if(!Number.isInteger(time))throw new Error("Manual events use whole seconds.");
    let value=null;
    if(type==="fill")value=number(item.value,0.15,-10,10,"Requested fill change");
    if(type==="lamp")value=number(item.value,75,0,100,"Lamp position");
    return {time_s:time,type,value};
  }).sort((a,b)=>a.time_s-b.time_s);
}

export function runWater(input,options={}) {
  const d=validateDesign(input),p=PROFILES[d.origin];
  const cameraSource=d.instrument==="camera"&&d.editor==="code"?d.code:defaultCode("camera",d);
  const heatSource=d.instrument==="temperature"&&d.editor==="code"?d.code:defaultCode("temperature",d);
  const cameraProgram=compileProgram("camera",cameraSource),heatProgram=compileProgram("temperature",heatSource);
  const duration=number(options.duration_s,24,1,60,"Trial length");
  const dt=number(options.dt_s,0.25,0.01,1,"Solver step");
  const substeps=Math.round(1/dt);
  if(!Number.isInteger(duration)||Math.abs(substeps*dt-1)>1e-8)throw new Error("Solver steps must divide a 1 s sample interval.");
  const scenario=options.scenario??(typeof options.intervention==="string"?options.intervention:"normal");
  const privatePhases=["normal","fill","glare","occluded","lamp","drift","probe-fault"];
  if(!privatePhases.includes(scenario))throw new Error("Unknown trial condition.");
  const scheduled=cleanEvents(options,duration),events=[],frames=[],references=[];
  let volume=d.fill_L,lamp=d.lamp,repaired=false,power=0,manualDelta=0;
  let heat={water_C:24.65,wall_C:24.65},probe=heat.water_C;
  const syntheticNoise=Array.from(String(options.seed??0)).reduce((n,c)=>(n*13+c.charCodeAt(0))%5,0);
  const fit=mountFit(d.mount),midpoint=Math.ceil(duration/2);
  const nominalCapacity=vesselCapacity(d.origin,d.vesselDiameter_mm,d.vesselHeight_mm);
  function pour(delta){
    const moved=transferVolume(volume,delta,nominalCapacity);
    if(moved.moved_L>0)heat.water_C=(volume*heat.water_C+moved.moved_L*22)/moved.volume_L;
    volume=moved.volume_L;
    return moved;
  }
  for(let second=0;second<=duration;second++){
    manualDelta=0;
    if(scenario==="fill"&&second===midpoint)pour(0.12);
    if(scenario==="lamp"&&second===midpoint)lamp=lamp>=50?20:80;
    for(const item of scheduled.filter(event=>event.time_s===second)){
      const event={...item,status:"applied"};
      if(item.type==="lamp")lamp=item.value;
      if(item.type==="fill"){const moved=pour(item.value);Object.assign(event,moved);delete event.volume_L;manualDelta+=moved.moved_L;}
      if(item.type==="service"){if(fit.removable)repaired=true;else event.status="blocked";}
      events.push(event);
    }
    const dry=volume<=1e-9;
    const sensorFault=dry||(scenario==="probe-fault"&&second>=midpoint&&!repaired);
    const measured=sensorFault?null:rounded(probe);
    power=thermostat(measured,power,heatProgram.target_C,heatProgram.band_C);
    const absoluteHeight=heightFromBottom(d,volume);
    const level=levelAtVolume(d,volume);
    const optical=renderCamera({level_mm:level,cameraHeight_mm:d.cameraHeight_mm,lamp,origin:d.origin,
      blocked:dry||scenario==="occluded",reflection:scenario==="glare"?"local":scenario==="lamp",drift_mm:scenario==="drift"&&!repaired?second*0.65:0,noise:syntheticNoise});
    const a=readRegion(optical,cameraProgram.A,d.calibration),b=readRegion(optical,cameraProgram.B,d.calibration);
    const warning=compareReadings(a.height_mm,b.height_mm,options.advisoryMuted ? null : cameraProgram.threshold_mm,cameraProgram.B!==null);
    frames.push({time_s:second,temperature_C:measured,heaterDuty:power,appliedPower_W:power*p.heater_W,
      regionA_mm:a.height_mm,regionB_mm:b.height_mm,warning,measurement_status:a.row===null?"unavailable":"available",
      lamp,pumpDelta_L:rounded(manualDelta),valveDuty:0,appearance:{surfaceBand:scenario==="occluded"?null:bound(Math.round(absoluteHeight/d.vesselHeight_mm*16),0,16),lamp},
      camera:{width:WIDTH,height:HEIGHT,pixels:Buffer.from(optical.pixels).toString("base64"),marks:{A:a.row,B:b.row},regions:{A:a.range,B:b.range}}});
    references.push({time_s:second,level_mm:rounded(level),temperature_C:rounded(heat.water_C)});
    if(second===duration||dry)continue;
    for(let k=0;k<substeps;k++){
      heat=heatStep(heat,volume,dt,power*p.heater_W);
      probe+=(heat.water_C-probe)*-Math.expm1(-dt/1.8);
    }
  }
  return {version:ENGINE_VERSION,frames,references,events};
}
