import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWaterService } from "./water-api.mjs";
import { distekCues } from "../public/water-distek-cues.js";
import { cytivaCues } from "../public/water-cytiva-cues.js";
import { parseReactorPath, reactorPath } from "../public/water-reactor-routes.js";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const LEGACY = new Set(["studio.html","studio.css","studio.js","scene.js","coach.js","experiment.js","learning.js","favicon.svg","reactor-mark.svg"]);
const AUDIO_FILES = new Set([
  "water-welcome.mp3",
  "media/intros/distek-questions.mp3", "media/intros/cytiva-questions.mp3",
  ...Object.keys(distekCues).map(key => "water-distek-" + key + ".mp3"),
  ...Object.keys(cytivaCues).map(key => "water-cytiva-" + key + ".mp3")
]);
const INTRO_ASSET = /^media\/intros\/(?:distek|cytiva)-intro\.(?:mp4|jpg|vtt|json)$/;
const MIMES={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",
  ".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".woff2":"font/woff2",
  ".mp3":"audio/mpeg",".mp4":"video/mp4",".vtt":"text/vtt; charset=utf-8",".json":"application/json; charset=utf-8"};

// Ignore unsupported units, multipart requests and malformed ranges. A valid
// request wholly outside the file returns 416 and the actual file length.
function singleByteRange(value,size) {
  const match=/^bytes=(\d*)-(\d*)$/i.exec(value??"");
  if(!match || (!match[1]&&!match[2])) return null;
  const length=BigInt(size);
  const first=match[1]?BigInt(match[1]):null;
  const last=match[2]?BigInt(match[2]):null;
  if(first!==null&&last!==null&&last<first) return null;
  if(length===0n || (first===null?last===0n:first>=length)) return {unsatisfied:true};
  if(first===null) return {start:Number(last>=length?0n:length-last),end:size-1};
  return {start:Number(first),end:last===null||last>=length?size-1:Number(last)};
}

export function startWaterServer({port=4176, logStartup=true, ...options}={}) {
  if (!Number.isInteger(port)||port<0||port>65535) throw Error("Invalid WATER_LAB_PORT.");
  const lab=createWaterService({...options,localInstructorCLI:true});
  const server=createServer(async(req,res)=>{
    try {
      const allowedHosts=new Set(["127.0.0.1","localhost"].map(host=>host+":"+server.address().port));
      if(!allowedHosts.has(req.headers.host)){res.writeHead(403).end("Use the local lab address");return;}
      const origin="http://"+req.headers.host;
      const url=new URL(req.url,origin);
      if(url.origin!==origin){res.writeHead(403).end("Use the local lab address");return;}
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Referrer-Policy","same-origin");
      if(url.pathname.startsWith("/api/water/")) {
        const args={method:req.method,headers:req.headers};
        if(req.method!=="GET"&&req.method!=="HEAD") Object.assign(args,{body:Readable.toWeb(req),duplex:"half"});
        const output=await lab.handle(new Request(url,args));
        res.writeHead(output.status,Object.fromEntries(output.headers));
        res.end(Buffer.from(await output.arrayBuffer())); return;
      }
      if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405,{Allow:"GET, HEAD"}).end();return;}
      if(url.pathname==="/water-manufacturing.html") {
        const params=url.searchParams;
        const device=params.get("device")==="cytiva"?"cytiva":"distek";
        const inLessons=params.get("view")==="lessons"||params.has("lesson");
        const oldLesson=params.get("lesson")??"";
        const lessonId=/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(oldLesson)?oldLesson:"";
        for(const key of ["device","view","lesson"])params.delete(key);
        res.writeHead(308,{Location:reactorPath(device,inLessons,lessonId)+url.search}).end();
        return;
      }
      const route=parseReactorPath(url.pathname);
      if(route && url.pathname.endsWith("/")) {
        res.writeHead(308,{Location:reactorPath(route.device,route.inLessons,route.lessonId)+url.search}).end();
        return;
      }
      const name=route?"water-manufacturing.html":url.pathname==="/"?"water-lab.html":url.pathname.slice(1);
      if(!LEGACY.has(name)&&!AUDIO_FILES.has(name)&&!INTRO_ASSET.test(name)&&name!=="water-welcome.vtt"&&!/^water-[a-z0-9-]+\.(?:html|css|m?js|svg|png|jpg|webp|woff2)$/.test(name)){
        res.writeHead(404).end("Not found");return;
      }
      const target=resolve(PUBLIC,name);
      const info=await stat(target);
      if(!info.isFile()){res.writeHead(404).end("Not found");return;}
      const headers={"Content-Type":MIMES[extname(target)]??"application/octet-stream","Content-Length":info.size,"Cache-Control":"no-cache"};
      if(AUDIO_FILES.has(name)||extname(target)===".mp4") {
        headers["Accept-Ranges"]="bytes";
        // No entity validator is advertised. An If-Range condition therefore falls back to the full representation.
        const range=req.method==="GET" && !req.headers["if-range"] ? singleByteRange(req.headers.range,info.size) : null;
        if(range?.unsatisfied) {
          res.writeHead(416,{...headers,"Content-Range":"bytes */"+info.size,"Content-Length":0}).end();
          return;
        }
        if(range) {
          headers["Content-Range"]="bytes "+range.start+"-"+range.end+"/"+info.size;
          headers["Content-Length"]=range.end-range.start+1;
        }
        res.writeHead(range?206:200,headers);
        if(req.method==="HEAD") res.end();
        else await pipeline(createReadStream(target,range??{}),res);
        return;
      }
      res.writeHead(200,headers);
      res.end(req.method==="HEAD"?undefined:await readFile(target));
    }catch(error){if(!res.headersSent)res.writeHead(error.code==="ENOENT"?404:500);res.end();}
  });
  server.on("close",()=>lab.close());
  server.listen(port,"127.0.0.1",()=>{
    if(!logStartup) return;
    console.log("Reactor Studio water lab: http://127.0.0.1:"+server.address().port);
    console.log("Student enrollment code:",lab.classCode);
    console.log("Instructor enrollment code:",lab.instructorCode);
  });
  return server;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const server=startWaterServer({port:Number(process.env.WATER_LAB_PORT??4176)});
  process.on("SIGINT",()=>server.close());
  process.on("SIGTERM",()=>server.close());
}
