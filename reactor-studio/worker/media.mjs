import {singleByteRange} from "../server/water-byte-range.mjs";

// The static asset binding serves a complete file even when a media player
// requests a later segment. Keep its cache validators and serve the named bytes.
export async function serveMedia(request, assets) {
  const originHeaders = new Headers(request.headers);
  originHeaders.delete("range");
  originHeaders.delete("if-range");
  originHeaders.set("accept-encoding", "identity");
  const asset = await assets.fetch(new Request(request, {headers:originHeaders}));
  if (asset.status !== 200) return asset;
  const headers = new Headers(asset.headers);
  const encoding = headers.get("content-encoding");
  if (encoding && encoding !== "identity") return asset;
  headers.set("accept-ranges", "bytes");
  const value = request.headers.get("range");
  const validator = request.headers.get("if-range");
  const matches = !validator || (!validator.startsWith("W/") &&
    (validator === headers.get("etag") || validator === headers.get("last-modified")));
  if (request.method !== "GET" || !value || !matches) {
    return new Response(asset.body, {status:200, headers});
  }

  // Bundled videos are under 5 MB. A sliced Blob gives the Worker a body with a
  // known byte length, so the player receives Content-Length as well as Content-Range.
  const file = await asset.blob();
  const range = singleByteRange(value, file.size);
  if (!range) return new Response(file, {status:200, headers});
  if (range.unsatisfied) {
    headers.set("content-range", "bytes */" + file.size);
    headers.set("content-length", "0");
    return new Response(null, {status:416, headers});
  }
  headers.set("content-range", "bytes " + range.start + "-" + range.end + "/" + file.size);
  headers.set("content-length", String(range.end - range.start + 1));
  return new Response(file.slice(range.start, range.end + 1), {status:206, headers});
}
