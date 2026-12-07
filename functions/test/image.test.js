import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { MAX_IMAGE_BYTES } from "../src/analyze.js";
import { inspectImage, readBounded } from "../src/image.js";

function png(width = 1200, height = 1800) {
  const bytes = Buffer.alloc(32);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

test("download accounting enforces actual bytes even if object metadata was incorrect", async () => {
  const source = Readable.from([Buffer.alloc(8), Buffer.alloc(8)]);
  await assert.rejects(readBounded(source, 15), {
    code: "failed-precondition",
  });
  assert.equal(source.destroyed, true);
  assert.deepEqual(
    await readBounded(
      Readable.from([Buffer.from("one"), Buffer.from("two")]),
      6,
    ),
    Buffer.from("onetwo"),
  );
  await assert.rejects(readBounded(Readable.from([])), {
    code: "failed-precondition",
  });
});

test("PNG dimensions come from the file signature instead of editable design metadata", () => {
  assert.deepEqual(inspectImage(png(), "image/png"), {
    mime: "image/png",
    width: 1200,
    height: 1800,
    bytes: png(),
  });
  assert.throws(() => inspectImage(png(), "image/jpeg"), {
    code: "failed-precondition",
  });
  assert.throws(() => inspectImage(png(0, 20), "image/png"), {
    code: "failed-precondition",
  });
  assert.throws(() => inspectImage(png(20_000, 20_000), "image/png"), {
    code: "failed-precondition",
  });
});

test("JPEG baseline and progressive dimension markers are supported", () => {
  for (const marker of [0xc0, 0xc2]) {
    const bytes = Buffer.from([
      0xff,
      0xd8,
      0xff,
      marker,
      0,
      8,
      8,
      0x02,
      0x58,
      0x03,
      0x20,
      0,
      0xff,
      0xd9,
    ]);
    assert.equal(inspectImage(bytes, "image/jpeg").width, 800);
    assert.equal(inspectImage(bytes, "image/jpeg").height, 600);
  }
});

test("WebP extended, lossy and lossless headers provide native dimensions", () => {
  const extended = Buffer.alloc(30);
  extended.write("RIFF", 0);
  extended.writeUInt32LE(22, 4);
  extended.write("WEBPVP8X", 8);
  extended.writeUInt32LE(10, 16);
  extended.writeUIntLE(799, 24, 3);
  extended.writeUIntLE(599, 27, 3);
  assert.equal(inspectImage(extended, "image/webp").width, 800);
  assert.equal(inspectImage(extended, "image/webp").height, 600);
  const lossy = Buffer.alloc(30);
  lossy.write("RIFF", 0);
  lossy.writeUInt32LE(22, 4);
  lossy.write("WEBPVP8 ", 8);
  lossy.writeUInt32LE(10, 16);
  Buffer.from([0x9d, 1, 0x2a]).copy(lossy, 23);
  lossy.writeUInt16LE(800, 26);
  lossy.writeUInt16LE(600, 28);
  assert.equal(inspectImage(lossy, "image/webp").width, 800);
  const lossless = Buffer.alloc(26);
  lossless.write("RIFF", 0);
  lossless.writeUInt32LE(18, 4);
  lossless.write("WEBPVP8L", 8);
  lossless.writeUInt32LE(5, 16);
  lossless[20] = 0x2f;
  lossless.writeUInt32LE(799 | (599 << 14), 21);
  assert.equal(inspectImage(lossless, "image/webp").height, 600);
});

test("oversized, SVG, mismatched and truncated files are rejected without a decoder", () => {
  assert.throws(
    () => inspectImage(Buffer.alloc(MAX_IMAGE_BYTES + 1), "image/png"),
    { code: "failed-precondition" },
  );
  assert.throws(
    () =>
      inspectImage(
        Buffer.from("<svg onload='anything'/>", "utf8"),
        "image/svg+xml",
      ),
    { code: "failed-precondition" },
  );
  assert.throws(
    () =>
      inspectImage(
        Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0xff, 0xff]),
        "image/jpeg",
      ),
    { code: "failed-precondition" },
  );
  const bytes = Buffer.alloc(20);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(1000, 4);
  bytes.write("WEBP", 8);
  assert.throws(() => inspectImage(bytes, "image/webp"), {
    code: "failed-precondition",
  });
});
