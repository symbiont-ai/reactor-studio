// Ignore unsupported units, multipart requests and malformed ranges. A valid
// request wholly outside the file returns 416 and the actual file length.
export function singleByteRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  const length = BigInt(size);
  const first = match[1] ? BigInt(match[1]) : null;
  const last = match[2] ? BigInt(match[2]) : null;
  if (first !== null && last !== null && last < first) return null;
  if (length === 0n || (first === null ? last === 0n : first >= length)) return {unsatisfied:true};
  if (first === null) return {start:Number(last >= length ? 0n : length - last), end:size - 1};
  return {start:Number(first), end:last === null || last >= length ? size - 1 : Number(last)};
}
