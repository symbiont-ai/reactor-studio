import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { compileProgram, defaultCode, ENGINE_VERSION, PROFILES, runWater, validateDesign } from "./water-engine.mjs";
import { assessMastery, guideTurn as starterTurn, guideTurnWithProvider as guideTurn } from "./water-guide.mjs";

const deriveKey = promisify(scrypt);
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SESSION_AGE_S = 7 * 24 * 3600;
const MAX_BODY_BYTES = 128 * 1024;
const CRITERIA = ["explain", "predict", "unfamiliar", "discriminate"];
const PRIVATE_TRIALS = ["fill", "lamp"];
const PRACTICE_CONDITIONS = ["normal", "fill", "lamp", "glare", "occluded", "drift", "probe-fault"];
const ORIGINS = ["distek", "cytiva", "blank"];
const TRIAL_CLOCK = Object.freeze({ duration_s:24, solverStep_s:0.25, observationStep_s:1, commandHold:"zero order" });
const hash = value => createHash("sha256").update(value).digest("hex");
const clock = () => new Date().toISOString();
const activeServices = new Map();

class LabError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function requireThat(test, status, code, message) {
  if (!test) throw new LabError(status, code, message);
}

function textField(value, name, max = 2400) {
  requireThat(typeof value === "string" && value.trim().length > 0 && value.length <= max,
    400, "invalid_input", `Supply a valid ${name} (up to ${max} characters).`);
  return value.trim();
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  }
  return value;
}

const signature = value => hash(JSON.stringify(canonical(value)));

// Changes invalidate only the teaching relationships that use those values.
const dependencies = {
  opticalPose:{fields:["cameraHeight_mm","calibration","vesselDiameter_mm","vesselHeight_mm","mount","assembly.camera"],measurement:"Capture paired marked frames and reference heights at the installed camera pose."},
  fillHeight:{fields:["vesselDiameter_mm","vesselHeight_mm","assembly.vessel"],measurement:"Measure vessel height against known water fills on the installed vessel."},
  thermalResponse:{fields:["vesselDiameter_mm","vesselHeight_mm","assembly.heater","assembly.vessel"],measurement:"Record a measured water heating and cooling curve at a known fill."},
  mountFit:{fields:["mount","assembly.mount"],measurement:"Measure a fabricated mount and removal clearance on the installed assembly."},
  thermometer:{fields:["assembly.probe"],measurement:"Compare the probe with a reference thermometer and record its step response."}
};
const atPath=(object,path)=>path.split(".").reduce((v,k)=>v?.[k],object);

function profileSource(origin,profile,sourceStatus="pinned at creation") {
  const baselineDesign=validateDesign({origin,vesselDiameter_mm:profile.diameter_mm,vesselHeight_mm:profile.height_mm},{draft:true});
  return {origin,name:profile.name,revision:profile.revision,profile:structuredClone(profile),baselineDesign,sourceStatus,
    modelVersion:ENGINE_VERSION,
    tolerances:{physicalDimensions_mm:null,cameraHeightError_mm:null,probeError_C:null,
      teachingSettings:{warningThreshold_mm:baselineDesign.threshold_mm,thermostatHalfBand_C:baselineDesign.band_C,
        nominalSlotAllowance_mm:Number((baselineDesign.mount.slot_mm-baselineDesign.mount.stock_mm).toFixed(3))},
      sameBuildReplay:"identical serialized frame values",editComparison:"exact normalized design values",
      note:"Physical uncertainties await measurements on the installed assembly."}};
}

function revisionCard(source,design) {
  const components={};
  for(const [key,{fields,measurement}] of Object.entries(dependencies)) {
    const changedFields=fields.filter(name=>signature(atPath(design,name))!==signature(atPath(source.baselineDesign,name)));
    components[key]={status:changedFields.length?"recalibration needed":"synthetic baseline",changedFields,measurement};
  }
  return {version:"water-model-card/1",source,components,sourceHash:signature(source),designHash:signature(design)};
}

function replayManifest(design,card,version,events) {
  const programs={};
  for(const instrument of ["camera","temperature"]) {
    const source=design.instrument===instrument && design.editor==="code" ? design.code : defaultCode(instrument,design);
    programs[instrument]=compileProgram(instrument,source);
  }
  const ordered=events.map(({time_s,type,value},index)=>({sequence:index+1,time_s,type,value}));
  const inputs={modelHash:signature({version,profile:card.source.profile}),designHash:signature(design),
    programHash:signature(programs),clock:TRIAL_CLOCK,interventions:ordered};
  return {version:"water-replay/1",engineVersion:version,baselineHash:card.sourceHash,...inputs,
    publicInputHash:signature(inputs),eventOrder:"Ascending simulation time, then input order for the same time."};
}
function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

async function readBody(request) {
  requireThat(request.headers.get("content-type")?.split(";")[0].trim() === "application/json",
    415, "json_required", "Use a JSON request.");
  requireThat(Number(request.headers.get("content-length")) <= MAX_BODY_BYTES, 413, "too_large", "Lab request exceeds 128 KiB.");
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new LabError(413, "too_large", "Lab request exceeds 128 KiB.");
      }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requireThat(data && typeof data === "object" && !Array.isArray(data), 400, "invalid_input", "Supply a JSON object.");
    return data;
  } catch (error) {
    if (error instanceof LabError) throw error;
    throw new LabError(400, "invalid_json", "The lab request was incomplete or invalid JSON.");
  }
}

function publicUser(row) {
  return { id: row.id, username: row.username, role: row.role, classId: row.class_id };
}

function validatedDraft(raw, draft = true) {
  requireThat(raw && typeof raw === "object" && !Array.isArray(raw) && ORIGINS.includes(raw.origin),
    400, "invalid_design", "Choose a Distek, Cytiva or blank project.");
  try {
    const normalized = validateDesign(raw, { draft });
    for (const field of ["strength", "focus"]) {
      if (raw[field] !== undefined) normalized[field] = textField(raw[field], field, 240);
    }
    return normalized;
  }
  catch (error) { throw new LabError(422, "invalid_design", String(error.message).slice(0, 320)); }
}

function publicRun(row, includeReference = Boolean(row.revealed_at)) {
  const result = { id: row.id, projectId: row.project_id, revision: row.revision, prediction: row.prediction,
    mode: row.mode, createdAt: row.created_at, version: row.engine_version, frames: JSON.parse(row.frames),
    events: JSON.parse(row.events), revealed: includeReference, traceHash: row.trace_hash,
    manifest:row.manifest?JSON.parse(row.manifest):null };
  if (includeReference) result.references = JSON.parse(row.refs);
  return result;
}

function authoredDesign(design,baseline) {
  if (design.origin==="blank") return Object.values(design.assembly).every(Boolean);
  const shared=["vesselDiameter_mm","vesselHeight_mm","mount"];
  const fields=design.instrument==="temperature" ? shared : [...shared,"cameraHeight_mm","calibration"];
  if (fields.some(key=>signature(design[key])!==signature(baseline[key]))) return true;
  const baselineRule=compileProgram(design.instrument,defaultCode(design.instrument,baseline));
  try {
    const activeRule=design.editor==="code" ? design.code : defaultCode(design.instrument,design);
    return signature(compileProgram(design.instrument,activeRule))!==signature(baselineRule);
  } catch { return false; } // An unfinished draft can be saved and tutored.
}

function tx(db, execute) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = execute();
    db.exec("COMMIT");
    return out;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function createWaterService(options = {}) {
  const filename = options.filename ?? process.env.WATER_LAB_DB ?? resolve(ROOT, ".sites-runtime", "water-lab.sqlite");
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  const catalog = options.catalog ?? PROFILES;
  const classCode = options.classCode ?? process.env.WATER_LAB_CLASS_CODE ?? "LAB";
  const instructorCode = options.instructorCode ?? process.env.WATER_LAB_INSTRUCTOR_CODE ?? randomBytes(12).toString("base64url");
  const classId = options.classId ?? process.env.WATER_LAB_CLASS_ID ?? "water-lab";
  requireThat(classCode && instructorCode && instructorCode !== classCode, 500, "configuration", "Use separate student and instructor enrollment codes.");
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, role TEXT NOT NULL, class_id TEXT NOT NULL,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS projects(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), class_id TEXT NOT NULL,
      origin TEXT NOT NULL, revision INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS revisions(
      project_id TEXT NOT NULL REFERENCES projects(id), revision INTEGER NOT NULL, title TEXT NOT NULL,
      design TEXT NOT NULL, saved_at TEXT NOT NULL, PRIMARY KEY(project_id,revision));
    CREATE TABLE IF NOT EXISTS project_sources(
      project_id TEXT PRIMARY KEY REFERENCES projects(id), source_revision TEXT);
    CREATE TABLE IF NOT EXISTS project_catalog(
      project_id TEXT PRIMARY KEY REFERENCES projects(id), source TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS revision_cards(
      project_id TEXT NOT NULL, revision INTEGER NOT NULL, card TEXT NOT NULL, PRIMARY KEY(project_id,revision),
      FOREIGN KEY(project_id,revision) REFERENCES revisions(project_id,revision));
    CREATE TABLE IF NOT EXISTS runs(
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, revision INTEGER NOT NULL, prediction TEXT NOT NULL,
      mode TEXT NOT NULL, scenario TEXT NOT NULL, seed INTEGER NOT NULL, engine_version TEXT NOT NULL,
      frames TEXT NOT NULL, refs TEXT NOT NULL, events TEXT NOT NULL, trace_hash TEXT NOT NULL,
      created_at TEXT NOT NULL, revealed_at TEXT, FOREIGN KEY(project_id,revision) REFERENCES revisions(project_id,revision));
    CREATE TABLE IF NOT EXISTS submissions(
      id TEXT PRIMARY KEY, run_id TEXT UNIQUE NOT NULL REFERENCES runs(id), explanation TEXT NOT NULL,
      created_at TEXT NOT NULL, mastery TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reviews(
      id TEXT PRIMARY KEY, submission_id TEXT NOT NULL REFERENCES submissions(id),
      reviewer TEXT NOT NULL REFERENCES users(id), feedback TEXT NOT NULL, criteria TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS turns(
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id),
      revision INTEGER NOT NULL, run_id TEXT REFERENCES runs(id), role TEXT NOT NULL, kind TEXT NOT NULL,
      text TEXT NOT NULL, action TEXT NOT NULL, assisted INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts(
      actor TEXT NOT NULL, action TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL,
      pointer TEXT NOT NULL, PRIMARY KEY(actor,action,key));
    CREATE TABLE IF NOT EXISTS submission_notes(
      submission_id TEXT PRIMARY KEY REFERENCES submissions(id), evidence TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS turn_providers(
      sequence INTEGER PRIMARY KEY REFERENCES turns(sequence), provider TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS turn_frames(
      sequence INTEGER PRIMARY KEY REFERENCES turns(sequence), frame_index INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS run_manifests(
      run_id TEXT PRIMARY KEY REFERENCES runs(id), manifest TEXT NOT NULL, private_input_hash TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner);
    CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_turns_project ON turns(project_id,revision);
  `);
  const get = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const exec = (sql, ...params) => db.prepare(sql).run(...params);
  for (const [origin, profile] of Object.entries(PROFILES)) {
    exec("INSERT OR IGNORE INTO project_sources SELECT id,? FROM projects WHERE origin=?", profile.revision, origin);
  }
  // Existing notebooks keep their original design and trace. Mark retrospectively attached metadata.
  tx(db,()=>{
    const old=all("SELECT p.*,s.source_revision FROM projects p JOIN project_sources s ON p.id=s.project_id LEFT JOIN project_catalog c ON p.id=c.project_id WHERE c.project_id IS NULL");
    for(const p of old) {
      const source=profileSource(p.origin,PROFILES[p.origin],"reconstructed from installed teaching model");
      source.revision=p.source_revision;
      exec("INSERT INTO project_catalog VALUES(?,?)",p.id,JSON.stringify(source));
    }
    const untagged=all("SELECT v.*,p.source FROM revisions v JOIN project_catalog p ON p.project_id=v.project_id LEFT JOIN revision_cards c ON c.project_id=v.project_id AND c.revision=v.revision WHERE c.project_id IS NULL");
    for(const v of untagged) exec("INSERT INTO revision_cards VALUES(?,?,?)",v.project_id,v.revision,JSON.stringify(revisionCard(JSON.parse(v.source),JSON.parse(v.design))));
  });

  function authenticate(request) {
    const raw = /(?:^|;\s*)water_session=([A-Za-z0-9_-]+)/.exec(request.headers.get("cookie") || "")?.[1];
    if (!raw) return null;
    return get("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>? AND u.class_id=?", hash(raw), Date.now(), classId) ?? null;
  }

  async function auth(action, body, request) {
    if (action === "session") {
      const user = authenticate(request);
      return json({ user: user ? publicUser(user) : null });
    }
    if (action === "logout") {
      const token = /(?:^|;\s*)water_session=([A-Za-z0-9_-]+)/.exec(request.headers.get("cookie") || "")?.[1];
      if (token) exec("DELETE FROM sessions WHERE token_hash=?", hash(token));
      return json({ user: null }, 200, { "Set-Cookie": "water_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });
    }
    const username = textField(body.username, "username", 64);
    const password = body.password;
    requireThat(typeof password === "string" && password.length >= 8 && password.length <= 256, 400, "invalid_input", "Use a password of 8 to 256 characters.");
    let user = get("SELECT * FROM users WHERE username=? COLLATE NOCASE", username);
    if (action === "enroll") {
      const role = body.role ?? "student";
      requireThat(["student","instructor"].includes(role), 400, "invalid_role", "Choose a course role.");
      requireThat(typeof body.classCode === "string" && body.classCode === (role === "instructor" ? instructorCode : classCode),
        403, "join_code", "The class enrollment code does not match the selected role.");
      const salt = randomBytes(16).toString("hex");
      const digest = (await deriveKey(password, salt, 32)).toString("hex");
      const id = randomUUID();
      const inserted = exec("INSERT INTO users VALUES(?,?,?,?,?,?) ON CONFLICT(username) DO NOTHING", id, username, role, classId, salt, digest);
      requireThat(inserted.changes === 1, 409, "username_taken", "This username already exists. Sign in or choose another.");
      user = get("SELECT * FROM users WHERE id=?", id);
    } else {
      const digest = await deriveKey(password, user?.salt ?? "water-lab-unknown", 32);
      requireThat(user?.class_id === classId && timingSafeEqual(digest, Buffer.from(user.password_hash, "hex")),
        401, "credentials", "The username or password does not match this class.");
    }
    const token = randomBytes(32).toString("base64url");
    exec("DELETE FROM sessions WHERE expires<=?", Date.now());
    exec("INSERT INTO sessions VALUES(?,?,?)", hash(token), user.id, Date.now() + SESSION_AGE_S*1000);
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return json({ user: publicUser(user) }, 200, { "Set-Cookie": `water_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_AGE_S}${secure}` });
  }

  function ownedProject(actor, projectId) {
    const row = get("SELECT * FROM projects WHERE id=? AND owner=? AND class_id=?", String(projectId), actor.id, actor.class_id);
    requireThat(row, 404, "project_missing", "Project unavailable for this account.");
    return row;
  }
  function snapshot(project, revision = project.revision) {
    const v = get("SELECT v.*,c.card FROM revisions v JOIN revision_cards c ON c.project_id=v.project_id AND c.revision=v.revision WHERE v.project_id=? AND v.revision=?", project.id, revision);
    requireThat(v, 404, "revision_missing", "Project revision unavailable.");
    return { id: project.id, revision, title: v.title, design: JSON.parse(v.design), origin: project.origin,
      templateVersion: get("SELECT source_revision FROM project_sources WHERE project_id=?",project.id)?.source_revision??null,
      modelCard:JSON.parse(v.card),updatedAt: v.saved_at };
  }
  function ownRun(actor, runId) {
    const row = get("SELECT r.*,m.manifest FROM runs r JOIN projects p ON p.id=r.project_id LEFT JOIN run_manifests m ON m.run_id=r.id WHERE r.id=? AND p.owner=? AND p.class_id=?", String(runId), actor.id, actor.class_id);
    requireThat(row, 404, "run_missing", "Run unavailable for this account.");
    return row;
  }
  function turns(projectId, revision) {
    return all("SELECT t.sequence,t.role,t.kind,t.text,t.action,t.assisted,t.run_id AS runId,t.created_at AS createdAt,p.provider,f.frame_index AS frameIndex FROM turns t LEFT JOIN turn_providers p ON p.sequence=t.sequence LEFT JOIN turn_frames f ON f.sequence=t.sequence WHERE t.project_id=? AND t.revision=? ORDER BY t.sequence", projectId, revision)
      .map(t=>({...t,assisted:Boolean(t.assisted)}));
  }
  function projectMastery(project, revision) {
    const {design,modelCard} = snapshot(project, revision);
    const authoredProgram = authoredDesign(design,modelCard.source.baselineDesign);
    const history = turns(project.id, revision);
    const rows = all("SELECT r.*,s.explanation FROM runs r LEFT JOIN submissions s ON s.run_id=r.id WHERE r.project_id=? AND r.revision=? ORDER BY r.created_at", project.id, revision);
    const runs = rows.map(row => {
      const r=publicRun(row), heat=design.instrument==="temperature";
      const frame=r.frames.findLast(f=>Number.isFinite(heat ? f.temperature_C : f.regionA_mm));
      const ref = frame && r.references?.find(t=>t.time_s===frame.time_s);
      const notes=history.filter(h=>h.runId===r.id);
      const notesOfKind=(kind)=>notes.filter(n=>n.role==="student"&&n.kind===kind).map(n=>n.text).join(" ");
      const evidenceGroup=heat ? (row.scenario==="fill" ? "heatFill" : "heatBaseline")
        : row.scenario==="fill" ? "level" : row.scenario==="lamp" ? "lighting" : null;
      return {id:r.id,revision:r.revision,mode:r.mode,instrument:design.instrument,source:authoredProgram?"student":"reference",authoredProgram,
        prediction:r.prediction,revealed:r.revealed,assisted:notes.some(h=>h.assisted),
        explanation:[row.explanation,notesOfKind("explanation")].filter(Boolean).join(" "),
        observation:notesOfKind("observation"),question:notesOfKind("question"),testPlan:notesOfKind("plan"),
        hasEstimate:Boolean(frame),evidenceGroup,manualTypes:r.events.filter(e=>e.status==="applied").map(e=>e.type),
        observedError_mm:ref && !heat ? Math.abs(frame.regionA_mm-ref.level_mm) : null,
        observedError_C:ref && heat ? Math.abs(frame.temperature_C-ref.temperature_C) : null};
    });
    const reviewEvidence={};
    for (const r of all("SELECT v.*,r.revision,r.id AS run_id FROM reviews v JOIN submissions s ON s.id=v.submission_id JOIN runs r ON r.id=s.run_id WHERE r.project_id=? AND r.revision=? ORDER BY v.rowid",project.id,revision)) {
      for (const c of JSON.parse(r.criteria)) reviewEvidence[c]={runId:r.run_id,designRevision:r.revision,reviewerId:r.reviewer,reason:r.feedback};
    }
    return assessMastery({design,runs,authoredProgram,hasWorkingVersion:authoredProgram && runs.length>0,previous:{},reviewEvidence});
  }
  const subSelection = `SELECT s.*,r.project_id,r.revision,p.owner,p.class_id,v.title,u.username
    FROM submissions s JOIN runs r ON r.id=s.run_id JOIN projects p ON p.id=r.project_id
    JOIN revisions v ON v.project_id=r.project_id AND v.revision=r.revision JOIN users u ON u.id=p.owner`;
  function subRow(actor,id) {
    const s=get(subSelection+" WHERE s.id=? AND p.class_id=? AND (p.owner=? OR ?='instructor')",String(id),actor.class_id,actor.id,actor.role);
    requireThat(s,404,"submission_missing","Submission unavailable for this account."); return s;
  }
  function subView(s) {
    const reviews=all("SELECT v.feedback,v.criteria,v.created_at AS createdAt,u.username AS reviewer FROM reviews v JOIN users u ON u.id=v.reviewer WHERE v.submission_id=? ORDER BY v.rowid",s.id)
      .map(r=>({...r,criteria:JSON.parse(r.criteria)}));
    const evidence=get("SELECT evidence FROM submission_notes WHERE submission_id=?",s.id);
    return {id:s.id,runId:s.run_id,projectId:s.project_id,revision:s.revision,title:s.title,username:s.username,
      explanation:s.explanation,createdAt:s.created_at,mastery:JSON.parse(s.mastery),reviews,feedback:reviews.at(-1)?.feedback??"",
      evidence:evidence?JSON.parse(evidence.evidence):null};
  }

  function repeatable(actor,action,body,write,view) {
    const key=textField(body.requestId,"request ID",120);
    const fingerprint=signature(body);
    const pointer=tx(db,()=>{
      const prior=get("SELECT * FROM receipts WHERE actor=? AND action=? AND key=?",actor.id,action,key);
      if(prior) {
        requireThat(prior.fingerprint===fingerprint,409,"retry_mismatch","This request ID was already used with different input.");
        return JSON.parse(prior.pointer);
      }
      const result=write();
      exec("INSERT INTO receipts VALUES(?,?,?,?,?)",actor.id,action,key,fingerprint,JSON.stringify(result));
      return result;
    });
    return view(pointer);
  }

  function manualEvents(input) {
    if (input===undefined) return [];
    requireThat(Array.isArray(input)&&input.length<=16,400,"interventions","Specify at most 16 manual interventions.");
    return input.map(e=>{
      requireThat(e && ["fill","lamp","service"].includes(e.type) && Number.isFinite(e.time_s) && e.time_s>=0 && e.time_s<=60,
        400,"interventions","Invalid manual intervention type or time.");
      requireThat(e.type==="service" || Number.isFinite(e.value), 400,"interventions","Supply a numeric intervention value.");
      return {time_s:e.time_s,type:e.type,value:e.value??0};
    });
  }

  async function perform(action,body,actor) {
    if (action==="projects") {
      return {projects:all("SELECT * FROM projects WHERE owner=? AND class_id=? ORDER BY rowid DESC",actor.id,actor.class_id).map(p=>snapshot(p))};
    }
    if (action==="create" || action==="save") {
      return repeatable(actor,action,body,()=>{
        const supplied=body.design;
        const profile=Object.hasOwn(catalog,supplied?.origin)?catalog[supplied.origin]:null;
        const design=validatedDraft(action==="create" && profile
          ? {vesselDiameter_mm:profile.diameter_mm,vesselHeight_mm:profile.height_mm,...supplied}:supplied);
        const id=action==="create"?randomUUID():String(body.projectId), now=clock();
        let revision=1,title,source;
        if (action==="create") {
          title=textField(body.title??"Water lab design","project name",100);
          exec("INSERT INTO projects VALUES(?,?,?,?,?,?)",id,actor.id,actor.class_id,design.origin,revision,now);
          source=profileSource(design.origin,profile);
          exec("INSERT INTO project_sources VALUES(?,?)",id,source.revision);
          exec("INSERT INTO project_catalog VALUES(?,?)",id,JSON.stringify(source));
        } else {
          const project=ownedProject(actor,id);
          requireThat(project.revision===body.baseRevision,409,"stale_revision","A newer revision exists. Reload before saving.");
          requireThat(project.origin===design.origin,422,"origin_immutable","Create a new project to change the template parent.");
          title=textField(body.title??snapshot(project).title,"project name",100);
          source=JSON.parse(get("SELECT source FROM project_catalog WHERE project_id=?",id).source);
          revision=project.revision+1;
          exec("UPDATE projects SET revision=? WHERE id=?",revision,id);
        }
        exec("INSERT INTO revisions VALUES(?,?,?,?,?)",id,revision,title,JSON.stringify(design),now);
        exec("INSERT INTO revision_cards VALUES(?,?,?)",id,revision,JSON.stringify(revisionCard(source,design)));
        return {id,revision};
      },ptr=>({project:snapshot(ownedProject(actor,ptr.id),ptr.revision)}));
    }
    if(action==="runs") {
      const p=ownedProject(actor,body.projectId);
      return {runs:all("SELECT id,revision,prediction,mode,revealed_at AS revealed,created_at AS createdAt FROM runs WHERE project_id=? ORDER BY rowid DESC",p.id)
        .map(r=>({...r,revealed:Boolean(r.revealed),projectId:p.id}))};
    }
    if(action==="getRun" || action==="reveal") {
      let row=ownRun(actor,body.runId);
      if(action==="reveal" && !row.revealed_at) {
        exec("UPDATE runs SET revealed_at=? WHERE id=?",clock(),row.id);
        row=ownRun(actor,row.id);
      }
      return {run:publicRun(row),project:snapshot(ownedProject(actor,row.project_id),row.revision)};
    }
    if(action==="run") {
      return repeatable(actor,action,body,()=>{
        const p=ownedProject(actor,body.projectId);
        requireThat(body.revision===p.revision,409,"stale_revision","Save or reload the current design before running.");
        const prediction=textField(body.prediction,"prediction");
        const mode=body.mode??"blind";
        requireThat(mode==="practice"||mode==="blind",400,"invalid_mode","Choose a practice or blind trial.");
        const revision=snapshot(p),card=revision.modelCard;
        const design=validatedDraft(revision.design,false);
        requireThat(card.source.modelVersion===ENGINE_VERSION && signature(card.source.profile)===signature(PROFILES[design.origin]),
          409,"pinned_model_unavailable","This revision requires its pinned simulator build for a new run. Recorded replays are available.");
        const interventions=manualEvents(body.interventions);
        const prior=get("SELECT scenario FROM runs WHERE project_id=? AND revision=? AND mode='blind' ORDER BY rowid DESC LIMIT 1",p.id,p.revision);
        const seed=randomBytes(4).readUInt32LE();
        const practiceCondition=body.practiceCondition??"normal";
        requireThat(PRACTICE_CONDITIONS.includes(practiceCondition) && (mode==="practice"||!body.practiceCondition),
          400,"invalid_condition","Choose a fixture in practice mode. The lab assigns blind conditions.");
        const scenario=mode==="practice"?practiceCondition:prior?PRIVATE_TRIALS.find(v=>v!==prior.scenario):PRIVATE_TRIALS[seed%PRIVATE_TRIALS.length];
        let result;
        try { result=runWater(design,{seed,scenario,interventions,duration_s:TRIAL_CLOCK.duration_s,dt_s:TRIAL_CLOCK.solverStep_s}); }
        catch(error) { throw new LabError(422,"simulation_input",String(error.message).slice(0,320)); }
        const runId=randomUUID();
        // Public trace identity includes only released program outputs. References and random seeds stay in the server record.
        const frames=JSON.stringify(result.frames), refs=JSON.stringify(result.references),events=JSON.stringify(result.events??[]);
        exec("INSERT INTO runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)",runId,p.id,p.revision,prediction,mode,scenario,seed,String(result.version),frames,refs,events,hash(frames),clock());
        const manifest=replayManifest(design,card,result.version,result.events);
        exec("INSERT INTO run_manifests VALUES(?,?,?)",runId,JSON.stringify(manifest),signature({seed,scenario,publicInputHash:manifest.publicInputHash}));
        return {runId};
      },p=>({run:publicRun(ownRun(actor,p.runId))}));
    }
    if(action==="history") {
      const p=ownedProject(actor,body.projectId);
      const rev=body.revision??p.revision;
      const {design}=snapshot(p,rev);
      const opening=starterTurn({message:"Start",design,focus:design.focus||design.instrument,strength:design.strength}).text;
      return {history:turns(p.id,rev),mastery:projectMastery(p,rev),opening};
    }
    if(action==="guide") {
      const p=ownedProject(actor,body.projectId);
      const row=body.runId?ownRun(actor,body.runId):null;
      requireThat(!row||row.project_id===p.id,400,"invalid_run","Choose a run from the same project.");
      const revision=row?.revision??p.revision;
      const design=snapshot(p,revision).design;
      const msg=textField(body.message,"message");
      const kind=body.kind??"question";
      requireThat(["question","idea","priorIdea","plan","observation","explanation"].includes(kind),400,"invalid_kind","Choose a supported note type.");
      const history=turns(p.id,revision);
      const mastery=projectMastery(p,revision);
      const run=row?publicRun(row):null;
      const frameIndex=body.frameIndex??(run?run.frames.length-1:null);
      requireThat(frameIndex===null || (run && Number.isInteger(frameIndex) && frameIndex>=0 && frameIndex<run.frames.length),
        400,"invalid_frame","Select a frame in the recorded run.");
      const priorIdeas=history.filter(h=>h.kind==="priorIdea"&&h.role==="student").map(h=>h.text);
      const reply=await guideTurn({message:msg,kind,design,run,frameIndex,priorIdeas,mastery,focus:design.focus??design.instrument,
        localInstructor:actor.role==="instructor"&&options.localInstructorCLI===true,
        strength:design.strength??"",history,evidenceNotes:history.filter(h=>h.role==="student")});
      tx(db,()=>{
        const sql="INSERT INTO turns(project_id,revision,run_id,role,kind,text,action,assisted,created_at) VALUES(?,?,?,?,?,?,?,?,?)";
        const student=exec(sql,p.id,revision,row?.id??null,"student",kind,msg,"",0,clock());
        const stored=exec(sql,p.id,revision,row?.id??null,"guide","reply",reply.text,reply.action,reply.assisted?1:0,clock());
        if (frameIndex!==null) for(const entry of [student,stored]) exec("INSERT INTO turn_frames VALUES(?,?)",entry.lastInsertRowid,frameIndex);
        exec("INSERT INTO turn_providers VALUES(?,?)",stored.lastInsertRowid,reply.provider??"local");
      });
      return {reply,...reply,mastery:projectMastery(p,revision)};
    }
    if(action==="submit") {
      return repeatable(actor,action,body,()=>{
        const r=ownRun(actor,body.runId);
        requireThat(r.revealed_at,409,"reference_pending","Reveal and inspect the independent reference before submitting.");
        const explanation=textField(body.explanation,"evidence-based explanation",6400);
        requireThat(!get("SELECT id FROM submissions WHERE run_id=?",r.id),409,"already_submitted","This run already has a frozen submission.");
        const id=randomUUID();
        exec("INSERT INTO submissions VALUES(?,?,?,?,?)",id,r.id,explanation,clock(),"{}");
        const m=projectMastery(ownedProject(actor,r.project_id),r.revision);
        exec("UPDATE submissions SET mastery=? WHERE id=?",JSON.stringify(m),id);
        exec("INSERT INTO submission_notes VALUES(?,?)",id,JSON.stringify({
          rubricVersion:"water-1",turns:turns(r.project_id,r.revision).filter(t=>t.runId===r.id)
        }));
        return {id};
      },ptr=>({submission:subView(subRow(actor,ptr.id))}));
    }
    if(action==="submissions") {
      return {submissions:all(subSelection+" WHERE p.class_id=? AND (p.owner=? OR ?='instructor') ORDER BY s.rowid DESC",
        actor.class_id,actor.id,actor.role).map(subView)};
    }
    if(action==="review"||action==="replay") {
      const s=subRow(actor,body.submissionId);
      if(action==="replay") {
        const row=get("SELECT r.*,m.manifest FROM runs r LEFT JOIN run_manifests m ON m.run_id=r.id WHERE r.id=?",s.run_id),project=get("SELECT * FROM projects WHERE id=?",s.project_id);
        return {submission:subView(s),project:snapshot(project,s.revision),run:publicRun(row,true)};
      }
      requireThat(actor.role==="instructor",403,"instructor_required","Only the assigned class instructor can review submissions.");
      const criteria=body.criteria??[];
      requireThat(Array.isArray(criteria)&&criteria.length<=CRITERIA.length&&criteria.every(c=>CRITERIA.includes(c)),400,"invalid_criteria","Use the course review criteria.");
      const feedback=textField(body.feedback,"review reason",4200);
      exec("INSERT INTO reviews VALUES(?,?,?,?,?,?)",randomUUID(),s.id,actor.id,feedback,JSON.stringify([...new Set(criteria)]),clock());
      return {submission:subView(s)};
    }
    throw new LabError(404,"action_missing","Unknown water lab action.");
  }

  async function handle(request) {
    try {
      const url=new URL(request.url);
      requireThat(request.method==="POST",405,"method","Use POST for lab actions.");
      requireThat(!request.headers.get("origin")||request.headers.get("origin")===url.origin,403,"origin","Use the studio's own origin.");
      const match=/^\/api\/water\/([a-zA-Z]+)\/?$/.exec(url.pathname);
      requireThat(match,404,"action_missing","Unknown water lab action.");
      const action=match[1],body=await readBody(request);
      if (["enroll","login","logout","session"].includes(action)) return await auth(action,body,request);
      const actor=authenticate(request);
      requireThat(actor&&actor.class_id===classId,401,"sign_in","Sign in to the water lab.");
      return json(await perform(action,body,actor));
    } catch(error) {
      if(error instanceof LabError) return json({code:error.code,error:error.message},error.status);
      console.error("Water lab action failed:",error.message);
      return json({code:"lab_unavailable",error:"The lab could not complete this action. Your saved design is preserved."},500);
    }
  }
  return {handle,close:()=>db.close(),classCode,instructorCode};
}

export function handleWaterRequest(request, options={}) {
  const key=options.filename??process.env.WATER_LAB_DB??"default";
  if(!activeServices.has(key)) activeServices.set(key,createWaterService(options));
  return activeServices.get(key).handle(request);
}
