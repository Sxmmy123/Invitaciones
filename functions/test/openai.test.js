import test from "node:test";
import assert from "node:assert/strict";
import { detectImage } from "../src/openai.js";

const image = {
  width: 1200,
  height: 1800,
  mime: "image/png",
  bytes: Buffer.from("image-fixture"),
};
const payload = {
  status: "completed",
  output: [
    {
      type: "message",
      content: [{ type: "output_text", text: '{"regions":[]}' }],
    },
  ],
};

test("external AI is mocked and receives only a private data image with store:false", async () => {
  let called = false;
  const result = await detectImage(image, {
    apiKey: "fixture-not-a-real-key",
    model: "gpt-6.1-sol",
    fetchImpl: async (url, options) => {
      called = true;
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(options.method, "POST");
      assert.equal(
        options.headers.Authorization,
        "Bearer fixture-not-a-real-key",
      );
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.equal(body.model, "gpt-6.1-sol");
      assert.ok(options.signal instanceof AbortSignal);
      return new Response(JSON.stringify(payload), { status: 200 });
    },
  });
  assert.equal(called, true);
  assert.deepEqual(result, { regions: [] });
});

test("an absent configured key stops before any external request", async () => {
  await assert.rejects(
    detectImage(image, {
      apiKey: "",
      model: "gpt-6.1-sol",
      fetchImpl: () => assert.fail("no fetch"),
    }),
    { code: "failed-precondition" },
  );
});

test("provider errors, messages and bodies are never returned to clients", async () => {
  for (const status of [401, 429, 500]) {
    await assert.rejects(
      detectImage(image, {
        apiKey: "fixture-not-a-real-key",
        model: "gpt-6.1-sol",
        fetchImpl: async () =>
          new Response("sensitive-provider-content", { status }),
      }),
      (error) => {
        assert.equal(
          error.code,
          status === 429 ? "resource-exhausted" : "unavailable",
        );
        assert.doesNotMatch(
          error.message,
          /sensitive-provider-content|fixture-not-a-real-key/,
        );
        return true;
      },
    );
  }
});

test("malformed and unbounded provider responses are rejected", async () => {
  for (const body of ["not-json", "x".repeat(1024 * 1024 + 1)])
    await assert.rejects(
      detectImage(image, {
        apiKey: "fixture-not-a-real-key",
        model: "gpt-6.1-sol",
        fetchImpl: async () => new Response(body),
      }),
      { code: "data-loss" },
    );
});
