import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const schema = fileURLToPath(new URL('./guide-choice.schema.json', import.meta.url));
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const cards = Object.freeze({
  evidence: 'Ask which visible observation supports or challenges the student’s explanation.',
  prediction: 'Invite a prediction and request a condition that would change the prediction.',
  comparison: 'Propose comparing two runs while changing a single variable.',
  scope: 'Ask what the teaching model can establish and which claims require independent evidence.'
});
const labels = {
  track: {instruments:'camera and waterline', actuators:'valve command versus travel', controls:'water-level controller', application:'synthetic product observations'},
  strength: {design:'3D design', code:'programming', observation:'measurement interpretation', control:'feedback control'},
  phase: {focus:'choosing a focus',strength:'discussing experience',probe:'initial diagnostic',design:'designing the first version',prediction:'predicting an outcome',test:'testing a committed version',evidence:'examining observations',reason:'explaining a result',retry:'starting a new case',extensions:'testing a new hypothesis'}
};
const topics = [
  [/\b(predict\w*|expect\w*|forecast|before the test|what will)\b/i,'predicting an outcome'],
  [/\b(compar\w*|differ\w*|versus|between|repeat\w*|change one|control variable)\b/i,'comparing conditions'],
  [/\b(evidence|measur\w*|observ\w*|readings?|trace|support\w*|why|explain\w*|error|result)\b/i,'interpreting observations'],
  [/\b(scope|limit\w*|real\w*|prove|guarantee\w*|outside|certain\w*|possible)\b/i,'model boundaries'],
  [/\b(sensor|camera|strip|mount|pixel|glare|reflect\w*|light\w*)\b/i,'optical instrument'],
  [/\b(valve|actuat\w*|command|position|motion)\b/i,'instrument motion'],
  [/\b(gain|target|control\w*|overshoot|feedback)\b/i,'feedback response'],
  [/\b(texture|appearance|firmness|proxy|yogurt|quality)\b/i,'observation of product quality'],
  [/\b(concept|confus\w*|new to|help|stuck|understand|start\w*)\b/i,'asking for conceptual help']
];

class GuideError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function eligibleCards(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 4) {
    throw new GuideError(400, 'Supply one to four eligible guide cards.');
  }
  const ids = list.map(item => typeof item === 'string' ? item : item?.id);
  if (!ids.every(id => typeof id === 'string' && Object.hasOwn(cards, id))) {
    throw new GuideError(400, 'An eligible card is unknown.');
  }
  return [...new Set(ids)];
}

function promptFor(question, ids, context) {
  if (typeof question !== 'string' || !question.trim() || question.length > 500) {
    throw new GuideError(400, 'Enter a question of up to 500 characters.');
  }
  // The classifier can only emit strings written here. Client prose, labels, and notebook data never reach the CLI.
  const cues = topics.filter(([pattern])=>pattern.test(question)).map(([,label])=>label);
  for (const [field, map] of Object.entries(labels)) {
    const value = context?.[field];
    if (typeof value === 'string' && Object.hasOwn(map,value)) cues.push(map[value]);
  }
  return [
    'Choose a single Socratic follow-up card for an engineering student. This is a text classification task.',
    'Use no tools. Select the best eligible id and return only the required JSON object.',
    'Canonical teaching cues: ' + (cues.join(', ') || 'general question about the learning studio'),
    'Eligible teaching moves:', ...ids.map(id=>id+' — '+cards[id])
  ].join('\n');
}

function childEnvironment() {
  const result = {};
  // Retain the local CLI login location and OS executable paths, with no API/provider overrides or keys.
  const accepted = new Set(['path','pathext','systemroot','windir','userprofile','home','homedrive','homepath',
    'appdata','localappdata','programdata','programfiles','programfiles(x86)','temp','tmp','tmpdir','codex_home',
    'lang','lc_all','https_proxy','http_proxy','no_proxy','ssl_cert_file','ssl_cert_dir']);
  for (const key of Object.keys(process.env)) {
    if (accepted.has(key.toLowerCase())) result[key] = process.env[key];
  }
  return result;
}

function runProcess(args, input, cwd, timeout) {
  return new Promise((resolveRun, reject) => {
    const cli = process.platform === 'win32' ? 'codex.exe' : 'codex';
    const proc = spawn(cli,args,{cwd,env:childEnvironment(),windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
    let stdout = '', stderr = '', byteCount = 0, failure = null;
    function stop(error) { failure ||= error; proc.kill('SIGKILL'); }
    const timer = setTimeout(()=>stop(new GuideError(504,'Codex took too long. Try the guide action again.')),timeout);
    proc.on('error',error=>{
      clearTimeout(timer);
      reject(new GuideError(503,error.code === 'ENOENT' ? 'Install the Codex CLI and sign in with ChatGPT on this computer.' : 'The local Codex CLI could not start.'));
    });
    function added(bytes,stream) {
      byteCount+=bytes.length;
      if (byteCount>512*1024) { stop(new GuideError(502,'Codex returned more data than expected.')); return; }
      if (stream==='stdout') stdout+=bytes.toString('utf8'); else stderr+=bytes.toString('utf8');
    }
    proc.stdout.on('data',data=>added(data,'stdout'));
    proc.stderr.on('data',data=>added(data,'stderr'));
    proc.stdin.on('error',()=>{}); // An early CLI exit may close standard input before it is written.
    proc.once('close',code=>{
      clearTimeout(timer);
      if (failure) reject(failure); else resolveRun({code,stdout,stderr});
    });
    proc.stdin.end(input);
  });
}

const disabledFeatures = ['shell_tool','unified_exec','apps','plugins','memories','multi_agent','multi_agent_v2','hooks',
  'image_generation','view_image','skill_mcp_dependency_install'];
function execArguments() {
  return ['--no-daemon','-a','never','exec','--ignore-user-config','--ignore-rules','--ephemeral','--skip-git-repo-check',
    '--sandbox','read-only','--color','never','--output-schema',schema,
    ...disabledFeatures.flatMap(name=>['--disable',name]),
    '-c','forced_login_method="chatgpt"','-c','model_provider="openai"','-c','mcp_servers={}',
    '-c','web_search="disabled"','-c','skills.bundled.enabled=false','-c','project_doc_max_bytes=0',
    '-c','shell_environment_policy.inherit="none"','-c','model_reasoning_effort="low"','-'];
}

// The injected runner is for local process tests. HTTP callers cannot supply or configure it.
export function createCardSelector(execute=runProcess) {
  let busy = false;
  return async function select(question, allowedCards, context={}) {
    const ids = eligibleCards(allowedCards);
    const prompt = promptFor(question,ids,context);
    if (busy) throw new GuideError(429,'A guide response is already running. Try again when it finishes.');
    busy = true;
    let cwd;
    try {
      cwd = await mkdtemp(join(tmpdir(),'reactor-guide-'));
      const login = await execute(['login','status'],'',cwd,10000);
      if (login.code !== 0 || !/^\s*logged in (?:using|with) chatgpt\b/im.test(login.stdout+'\n'+login.stderr)) {
        throw new GuideError(503,'Sign in to the local Codex CLI with ChatGPT, then retry.');
      }
      const result = await execute(execArguments(),prompt,cwd,75000);
      if (result.code !== 0) {
        const out = result.stderr;
        if (/usage limit|rate.limit|quota|usage cap/i.test(out)) throw new GuideError(429,'Your Codex usage limit was reached. The studio guide remains available.');
        throw new GuideError(503,'The local Codex session could not complete the request. Check the CLI sign-in and connection.');
      }
      let output;
      try { output=JSON.parse(result.stdout.trim()); } catch { /* Invalid structured output is rejected below. */ }
      if (!output || Object.keys(output).length!==1 || !ids.includes(output.id)) {
        throw new GuideError(502,'Codex returned an ineligible guide selection.');
      }
      return {id:output.id,mode:'codex-cli'};
    } finally {
      busy = false;
      if(cwd) await rmdir(cwd).catch(()=>{}); // Remove only the empty directory created for this request.
    }
  };
}
export const selectGuideCard = createCardSelector();

function reply(res, status, value, extra={}) {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',
    'x-content-type-options':'nosniff',...extra}); res.end(JSON.stringify(value));
}
async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new GuideError(415,'Send a JSON guide request.');
  }
  const chunks=[];
  let bytes=0;
  for await (const chunk of req) {
    bytes+=chunk.length;
    if(bytes>8192) throw new GuideError(413,'Guide request is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new GuideError(400,'The guide request must contain valid JSON.'); }
}

const media = {html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',svg:'image/svg+xml',png:'image/png',webp:'image/webp',ico:'image/x-icon'};
export function createPreviewServer(selector=selectGuideCard) {
  let active = false;
  const server=createServer(async(req,res)=>{
    const port=server.address()?.port;
    const host=req.headers.host;
    if (![ 'localhost:'+port,'127.0.0.1:'+port ].includes(host)) {reply(res,403,{error:'Use the loopback studio address.'});return;}
    const origin='http://'+host;
    try {
      const url=new URL(req.url,origin);
      if(url.origin!==origin) {reply(res,400,{error:'Use an origin-relative path.'});return;}
      if(url.pathname==='/api/guide') {
        if(req.method==='GET'){reply(res,200,{mode:'codex-cli',localOnly:true});return;}
        if(req.method!=='POST'){reply(res,405,{error:'Use POST.'},{allow:'GET, POST'});return;}
        if(req.headers.origin!==origin || req.headers['sec-fetch-site']==='cross-site') {
          reply(res,403,{error:'Open the studio locally to use this guide.'});return;
        }
        if(active){reply(res,429,{error:'Another local guide request is running.'});return;}
        const data=await body(req);
        if(!data || Array.isArray(data) || typeof data!=='object')throw new GuideError(400,'Invalid guide request.');
        if(active){reply(res,429,{error:'Another local guide request is running.'});return;}
        active=true;
        try {reply(res,200,await selector(data.question,data.allowedCards,data));}
        finally {active=false;}
        return;
      }
      if(url.pathname==='/api/notebook') {
        if(req.method==='GET'){reply(res,200,{user:null,revision:0,notebook:null});return;}
        reply(res,401,{error:'This local studio uses a device notebook.'});return;
      }
      if(req.method!=='GET'&&req.method!=='HEAD'){reply(res,405,{error:'Use GET.'},{allow:'GET, HEAD'});return;}
      const file=url.pathname==='/'?'studio.html':url.pathname.slice(1);
      const matched=/^([A-Za-z0-9][\w.-]{0,80})\.(html|css|js|svg|png|webp|ico)$/.exec(file);
      if(!matched){reply(res,404,{error:'Page not found.'});return;}
      let content;
      try{content=await readFile(join(publicDir,file));}catch{reply(res,404,{error:'Page not found.'});return;}
      res.writeHead(200,{'content-type':media[matched[2]],'cache-control':'no-store','x-content-type-options':'nosniff',
        'x-frame-options':'DENY','referrer-policy':'no-referrer',
        'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});res.end(req.method==='HEAD'?undefined:content);
    } catch(error) {
      if(!res.headersSent)reply(res,error instanceof GuideError?error.status:500,{error:error instanceof GuideError?error.message:'The local guide request could not be completed.'});
      else res.end();
    }
  });
  server.requestTimeout=12000;
  server.headersTimeout=10000;
  return server;
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const args=process.argv.slice(2);
  const port=args.length===0?4173:args.length===2 && args[0]==='--port' ? Number(args[1]):NaN;
  if(!Number.isInteger(port)||port<1||port>65535) throw new Error('Usage: node server/cli-guide.mjs [--port 4173]');
  createPreviewServer().listen(port,'127.0.0.1',()=>console.log('Reactor Studio: http://127.0.0.1:'+port+'/'));
}
