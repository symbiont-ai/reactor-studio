import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {teaserAssets} from "../server/water-teaser-assets.mjs";

// Read-only transport check, safe to run against an active classroom.
const origin = new URL(process.argv[2] ?? "http://127.0.0.1:4198").origin;
for (const [extension, type] of [["jpg", "image/jpeg"], ["en.vtt", "text/vtt"]]) {
  const path = "media/intros/algae-design-walkthrough." + extension;
  const response = await fetch(origin + "/" + path);
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("content-type")?.split(";")[0], type);
  const file = await readFile(new URL("../public/" + path, import.meta.url));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), file);
  console.log("PASS walkthrough content type and original bytes:", path);
}
for (const [path, mime] of [
  ["media/teaser/reactor-studio-teaser.mp4", "video/mp4"],
  ["media/intros/algae-design-walkthrough.mp4", "video/mp4"],
  ["media/intros/distek-intro.mp4", "video/mp4"], ["media/intros/cytiva-intro.mp4", "video/mp4"],
  ["media/intros/cytiva-questions.mp3", "audio/mpeg"], ["water-distek-intro.mp3", "audio/mpeg"]
]) {
  const file = await readFile(teaserAssets.get(path) ?? new URL("../public/" + path, import.meta.url));
  const url = origin + "/" + path;
  const info = await fetch(url, {method:"HEAD", headers:{range:"bytes=1-3"}});
  assert.equal(info.status, 200);
  assert.equal(info.headers.get("accept-ranges"), "bytes");
  assert.equal(info.headers.get("content-type"), mime);
  assert.equal(info.headers.get("content-range"), null);
  assert.equal((await info.arrayBuffer()).byteLength, 0);
  const etag = info.headers.get("etag");
  assert.ok(etag);
  for (const [range, start, end] of [
    ["bytes=0-15", 0, 16], ["bytes=40-62", 40, 63], ["bytes=-8", file.length - 8, file.length],
    ["bytes=" + (file.length - 9) + "-", file.length - 9, file.length]
  ]) {
    const part = await fetch(url, {headers:{range, "if-range":etag}});
    assert.equal(part.status, 206, path + " " + range);
    assert.equal(part.headers.get("content-range"), `bytes ${start}-${end-1}/${file.length}`);
    assert.equal(part.headers.get("content-length"), String(end - start));
    assert.equal(part.headers.get("etag"), etag);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), file.subarray(start, end));
  }
  const outside = await fetch(url, {headers:{range:"bytes=" + file.length + "-"}});
  assert.equal(outside.status, 416);
  assert.equal(outside.headers.get("content-range"), "bytes */" + file.length);
  assert.equal((await outside.arrayBuffer()).byteLength, 0);
  const stale = await fetch(url, {headers:{range:"bytes=4-11", "if-range":'"old-version"'}});
  assert.equal(stale.status, 200);
  assert.deepEqual(Buffer.from(await stale.arrayBuffer()), file);
  console.log("PASS classroom media ranges, validators, and original bytes:", path);
}
