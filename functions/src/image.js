import { DetectionError, MAX_IMAGE_BYTES } from "./analyze.js";

const invalid = () =>
  new DetectionError(
    "failed-precondition",
    "Usa una imagen PNG, JPEG o WebP válida de hasta 20 MB.",
  );

export async function readBounded(stream, limit = MAX_IMAGE_BYTES) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) throw invalid();
      chunks.push(bytes);
    }
    if (!size) throw invalid();
    return Buffer.concat(chunks, size);
  } finally {
    if (!stream.destroyed) stream.destroy();
  }
}

function jpegSize(bytes) {
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) throw invalid();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda || marker === undefined) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) throw invalid();
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) throw invalid();
    if (
      [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
        0xcf,
      ].includes(marker)
    ) {
      if (length < 8) throw invalid();
      return {
        width: bytes.readUInt16BE(offset + 5),
        height: bytes.readUInt16BE(offset + 3),
      };
    }
    offset += length;
  }
  throw invalid();
}

function webpSize(bytes) {
  const end = bytes.readUInt32LE(4) + 8;
  if (end > bytes.length || end < 20) throw invalid();
  for (let offset = 12; offset + 8 <= end;) {
    const kind = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4),
      payload = offset + 8;
    if (payload + size > end) throw invalid();
    if (kind === "VP8X" && size >= 10)
      return {
        width: bytes.readUIntLE(payload + 4, 3) + 1,
        height: bytes.readUIntLE(payload + 7, 3) + 1,
      };
    if (
      kind === "VP8 " &&
      size >= 10 &&
      bytes
        .subarray(payload + 3, payload + 6)
        .equals(Buffer.from([0x9d, 0x01, 0x2a]))
    )
      return {
        width: bytes.readUInt16LE(payload + 6) & 0x3fff,
        height: bytes.readUInt16LE(payload + 8) & 0x3fff,
      };
    if (kind === "VP8L" && size >= 5 && bytes[payload] === 0x2f) {
      const bits = bytes.readUInt32LE(payload + 1);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    offset = payload + size + (size % 2);
  }
  throw invalid();
}

export function inspectImage(bytes, contentType) {
  if (
    !Buffer.isBuffer(bytes) ||
    !bytes.length ||
    bytes.length > MAX_IMAGE_BYTES
  )
    throw invalid();
  let mime, size;
  if (
    bytes.length >= 24 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.toString("ascii", 12, 16) === "IHDR"
  ) {
    mime = "image/png";
    size = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  } else if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    mime = "image/jpeg";
    size = jpegSize(bytes);
  } else if (
    bytes.length >= 20 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    mime = "image/webp";
    size = webpSize(bytes);
  } else throw invalid();
  const declared = String(contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (
    declared !== mime ||
    size.width < 1 ||
    size.height < 1 ||
    size.width > 20000 ||
    size.height > 20000 ||
    size.width * size.height > 100_000_000
  )
    throw invalid();
  return { ...size, mime, bytes };
}
