import test from "node:test";
import assert from "node:assert/strict";
import {
  editInvitationImages,
  MAX_EDIT_RESPONSE_BYTES,
  parseEditedImages,
} from "../src/image-edit.js";

function png(width = 1024, height = 1536) {
  const bytes = Buffer.alloc(32);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}
const image = { bytes: png(), mime: "image/png", width: 1024, height: 1536 };
const options = {
  apiKey: "fixture-not-a-real-key",
  model: "gpt-image-2.6-sunburst",
};
const output = () => ({
  data: Array.from({ length: 3 }, (_, index) => {
    const bytes = png();
    bytes[31] = index;
    return { b64_json: bytes.toString("base64") };
  }),
});

test("Images Edit receives one private reference, n=3, high quality PNG and no unsupported fidelity parameter", async () => {
  let calls = 0;
  const result = await editInvitationImages(image, "Hora: 14:20", {
    ...options,
    fetchImpl: async (url, request) => {
      calls++;
      assert.equal(url, "https://api.openai.com/v1/images/edits");
      assert.equal(request.method, "POST");
      assert.equal(
        request.headers.Authorization,
        "Bearer fixture-not-a-real-key",
      );
      assert.equal(request.headers["Content-Type"], undefined); // native multipart boundary
      assert.ok(request.signal instanceof AbortSignal);
      const form = request.body;
      assert.ok(form instanceof FormData);
      for (const [name, value] of Object.entries({
        model: options.model,
        n: "3",
        quality: "high",
        size: "auto",
        output_format: "png",
        prompt: "Hora: 14:20",
      }))
        assert.equal(form.get(name), value);
      assert.equal(form.has("input_fidelity"), false);
      assert.equal(form.has("response_format"), false);
      assert.equal(form.getAll("image[]").length, 1);
      assert.equal(form.get("image[]").type, "image/png");
      assert.deepEqual(
        Buffer.from(await form.get("image[]").arrayBuffer()),
        image.bytes,
      );
      return new Response(JSON.stringify(output()));
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.length, 3);
  assert.deepEqual(result[0], image);
});

test("unconfigured generation never makes an external request", async () => {
  await assert.rejects(
    editInvitationImages(image, "prompt", {
      ...options,
      apiKey: "",
      fetchImpl: () => assert.fail("no request"),
    }),
    { code: "failed-precondition" },
  );
});

test("provider failures are sanitized and never automatically retried", async () => {
  for (const status of [400, 401, 403, 404, 429, 500]) {
    let calls = 0;
    await assert.rejects(
      editInvitationImages(image, "prompt", {
        ...options,
        fetchImpl: async () => {
          calls++;
          return new Response("private-provider-content", { status });
        },
      }),
      (error) => {
        assert.equal(
          error.code,
          status === 429
            ? "resource-exhausted"
            : status < 500
              ? "failed-precondition"
              : "unavailable",
        );
        assert.doesNotMatch(error.message, /private-provider|fixture-not/);
        return true;
      },
    );
    assert.equal(calls, 1);
  }
  await assert.rejects(
    editInvitationImages(image, "prompt", {
      ...options,
      fetchImpl: async () => {
        throw new DOMException("sensitive-network-detail", "TimeoutError");
      },
    }),
    { code: "deadline-exceeded" },
  );
});

test("fewer or extra images, URL-only results, malformed base64, wrong signatures and excessive dimensions are rejected", () => {
  const malformed = [
    {},
    { data: output().data.slice(0, 2) },
    { data: [...output().data, output().data[0]] },
    { data: Array(3).fill(output().data[0]) },
    {
      data: [
        { url: "https://untrusted.example/image.png" },
        ...output().data.slice(1),
      ],
    },
    { data: [{ b64_json: "!!!!" }, ...output().data.slice(1)] },
    {
      data: [
        { b64_json: Buffer.from("not-a-png").toString("base64") },
        ...output().data.slice(1),
      ],
    },
    {
      data: [
        { b64_json: png(20_000, 20_000).toString("base64") },
        ...output().data.slice(1),
      ],
    },
  ];
  for (const value of malformed)
    assert.throws(() => parseEditedImages(value), { code: "data-loss" });
});

test("invalid JSON and streamed oversized responses stop with a safe error", async () => {
  await assert.rejects(
    editInvitationImages(image, "prompt", {
      ...options,
      fetchImpl: async () => new Response("private-not-json"),
    }),
    { code: "data-loss" },
  );
  let cancelled = false;
  await assert.rejects(
    editInvitationImages(image, "prompt", {
      ...options,
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(MAX_EDIT_RESPONSE_BYTES + 1));
            },
            cancel() {
              cancelled = true;
            },
          }),
        ),
    }),
    { code: "data-loss" },
  );
  assert.equal(cancelled, true);
});
