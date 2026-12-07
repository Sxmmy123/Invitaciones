import test from "node:test";
import assert from "node:assert/strict";
import {
  buildResponseBody,
  createAnalyzeDesign,
  DetectionError,
  FIELDS,
  MAX_REGIONS,
  nextQuota,
  parseResponse,
  sanitizeRegions,
  validateDesignId,
  validateOriginalPath,
} from "../src/analyze.js";

const image = {
  width: 1200,
  height: 1800,
  mime: "image/png",
  bytes: Buffer.from("image-fixture"),
};
const region = (changes = {}) => ({
  id: "ai-id",
  field: "graduate",
  originalText: "María Pérez",
  textTemplate: "",
  x: 10,
  y: 20,
  width: 60,
  height: 8,
  fontFamily: "Arial",
  fontSize: 40,
  color: "#112233",
  align: "center",
  backgroundColor: "",
  fontWeight: 400,
  italic: false,
  ...changes,
});
const completed = (value) => ({
  status: "completed",
  output: [
    {
      type: "message",
      content: [{ type: "output_text", text: JSON.stringify(value) }],
    },
  ],
});

test("only authenticated administrators reach design access or external analysis", async () => {
  const steps = [];
  const analyze = createAnalyzeDesign({
    authorizeAndConsume: async () => {
      steps.push("authorize");
      throw new DetectionError("permission-denied", "Solo administradores");
    },
    getDesign: async () => steps.push("design"),
    downloadImage: async () => steps.push("download"),
    detect: async () => steps.push("detect"),
  });
  await assert.rejects(analyze({ data: { designId: "one" } }), {
    code: "unauthenticated",
  });
  assert.deepEqual(steps, []);
  await assert.rejects(
    analyze({ auth: { uid: "client" }, data: { designId: "one" } }),
    { code: "permission-denied" },
  );
  assert.deepEqual(steps, ["authorize"]);
});

test("the handler reads the stored image path and returns suggestions without modifying the design", async () => {
  const calls = [];
  const result = { regions: [region()] };
  const analyze = createAnalyzeDesign({
    authorizeAndConsume: async (uid) => calls.push(["authorize", uid]),
    getDesign: async (id) => {
      calls.push(["design", id]);
      return { originalPath: "designs/one/images/a.png" };
    },
    downloadImage: async (path) => {
      calls.push(["download", path]);
      return image;
    },
    detect: async (received) => {
      assert.equal(received, image);
      return result;
    },
  });
  assert.equal(
    await analyze({ auth: { uid: "admin" }, data: { designId: "one" } }),
    result,
  );
  assert.deepEqual(calls, [
    ["authorize", "admin"],
    ["design", "one"],
    ["download", "designs/one/images/a.png"],
  ]);
});

test("a missing or incorrectly scoped design never reaches download", async () => {
  let downloaded = false;
  const deps = {
    authorizeAndConsume: async () => {},
    getDesign: async () => null,
    downloadImage: async () => {
      downloaded = true;
    },
    detect: async () => {},
  };
  const request = { auth: { uid: "admin" }, data: { designId: "one" } };
  await assert.rejects(createAnalyzeDesign(deps)(request), {
    code: "not-found",
  });
  deps.getDesign = async () => ({
    originalPath: "designs/another/images/a.png",
  });
  await assert.rejects(createAnalyzeDesign(deps)(request), {
    code: "failed-precondition",
  });
  assert.equal(downloaded, false);
});

test("callable input rejects URLs, paths and additional client-controlled properties", () => {
  for (const input of [
    null,
    [],
    {},
    { designId: "../x" },
    { designId: "https://example.com" },
    { designId: "x", imageUrl: "https://example.com" },
    { designId: "x".repeat(129) },
  ])
    assert.throws(() => validateDesignId(input), { code: "invalid-argument" });
  assert.equal(
    validateDesignId({ designId: "Design_123-abc" }),
    "Design_123-abc",
  );
});

test("a design pending deletion never reaches image download or paid analysis", async () => {
  const analyze = createAnalyzeDesign({
    authorizeAndConsume: async () => {},
    getDesign: async () => ({
      deleting: true,
      originalPath: "designs/one/images/original.png",
    }),
    downloadImage: async () =>
      assert.fail("must not download a deleting design"),
    detect: async () => assert.fail("must not analyze a deleting design"),
  });
  await assert.rejects(
    analyze({ auth: { uid: "admin" }, data: { designId: "one" } }),
    { code: "failed-precondition" },
  );
});

test("object paths stay inside the selected design image folder", () => {
  for (const path of [
    undefined,
    "https://example.com/a.png",
    "gs://bucket/a.png",
    "designs/x/images/a.png",
    "designs/one/fonts/a.ttf",
    "designs/one/images/",
    "designs/one/images/../a.png",
    "designs/one/images/%2E%2E/a.png",
    "designs/one/images/a\\b.png",
    "designs/one/images//a.png",
    "designs/one/images/a\u0000.png",
  ])
    assert.throws(() => validateOriginalPath("one", path), {
      code: "failed-precondition",
    });
  assert.equal(
    validateOriginalPath("one", "designs/one/images/source.png"),
    "designs/one/images/source.png",
  );
});

test("quota enforces cooldown and four attempts per minute", () => {
  const start = 600_000;
  let usage = nextQuota({}, start);
  assert.throws(() => nextQuota(usage, start + 9999), {
    code: "resource-exhausted",
  });
  for (const elapsed of [15_000, 30_000, 45_000])
    usage = nextQuota(usage, start + elapsed);
  assert.equal(usage.minuteCount, 4);
  assert.throws(() => nextQuota(usage, start + 59_000), {
    code: "resource-exhausted",
  });
  assert.equal(nextQuota(usage, start + 60_000).minuteCount, 1);
});

test("the daily limit survives minute rollover and resets at the next UTC day", () => {
  const now = 12 * 60 * 60 * 1000;
  const previous = {
    day: 0,
    dayCount: 40,
    minute: 0,
    minuteCount: 0,
    lastAt: now - 60_000,
  };
  assert.throws(() => nextQuota(previous, now), { code: "resource-exhausted" });
  assert.equal(nextQuota(previous, 86_400_000).dayCount, 1);
});

test("the Responses request is vision-only, non-storing and uses a strict bounded schema", () => {
  const body = buildResponseBody(image, "gpt-6.1-sol");
  assert.equal(body.model, "gpt-6.1-sol");
  assert.equal(body.store, false);
  assert.equal(body.text.format.type, "json_schema");
  assert.equal(body.text.format.strict, true);
  assert.equal(body.text.format.schema.additionalProperties, false);
  assert.equal(body.text.format.schema.properties.regions.maxItems, 80);
  assert.deepEqual(
    body.text.format.schema.properties.regions.items.properties.field.enum,
    FIELDS,
  );
  assert.match(body.input[0].content[1].image_url, /^data:image\/png;base64,/);
  assert.equal(body.tools, undefined);
  assert.equal(body.previous_response_id, undefined);
});

test("regions clamp to the image and never expose duplicate or untrusted identifiers", () => {
  const result = sanitizeRegions(
    {
      regions: [
        region({
          x: -4,
          y: 99,
          width: 200,
          height: 50,
          fontSize: 9999,
          color: "url(x)",
          backgroundColor: null,
        }),
        region({ id: "ai-id" }),
      ],
    },
    image,
  );
  assert.equal(result.regions[0].id, "region-1");
  assert.equal(result.regions[1].id, "region-2");
  assert.equal(result.regions[0].x, 0);
  assert.equal(result.regions[0].width, 100);
  assert.equal(result.regions[0].height, 1);
  assert.equal(result.regions[0].fontSize, 1800);
  assert.equal(result.regions[0].color, "#000000");
  assert.equal(result.regions[0].backgroundColor, "");
});

test("invalid fields, nonfinite geometry and excess region counts are rejected", () => {
  for (const item of [
    region({ field: "billing" }),
    region({ x: NaN }),
    region({ height: Infinity }),
    region({ align: "justify" }),
    region({ fontWeight: 900 }),
  ])
    assert.throws(() => sanitizeRegions({ regions: [item] }, image), {
      code: "data-loss",
    });
  assert.throws(
    () =>
      sanitizeRegions(
        { regions: Array.from({ length: MAX_REGIONS + 1 }, () => region()) },
        image,
      ),
    { code: "data-loss" },
  );
  assert.deepEqual(sanitizeRegions({ regions: [] }, image), { regions: [] });
});

test("font suggestions stay within the editor's shared limits", () => {
  const result = sanitizeRegions(
    { regions: [region({ fontFamily: "f".repeat(180), fontSize: 5000 })] },
    { ...image, height: 6000 },
  );
  assert.equal(result.regions[0].fontFamily.length, 100);
  assert.equal(result.regions[0].fontSize, 2000);
});

test("templates preserve allowed placeholders and reject unknown data references", () => {
  assert.equal(
    sanitizeRegions(
      {
        regions: [
          region({
            field: "template",
            textTemplate: "Celebramos con {{graduate}} el {{eventDate}}",
          }),
        ],
      },
      image,
    ).regions[0].textTemplate,
    "Celebramos con {{graduate}} el {{eventDate}}",
  );
  assert.throws(
    () =>
      sanitizeRegions(
        {
          regions: [region({ field: "template", textTemplate: "{{secret}}" })],
        },
        image,
      ),
    { code: "data-loss" },
  );
  assert.equal(
    sanitizeRegions({ regions: [region({ textTemplate: "ignored" })] }, image)
      .regions[0].textTemplate,
    "",
  );
});

test("only completed structured output is parsed; refusals and truncation never become editable regions", () => {
  assert.equal(
    parseResponse(completed({ regions: [region()] }), image).regions[0]
      .originalText,
    "María Pérez",
  );
  assert.throws(
    () => parseResponse({ status: "incomplete", output: [] }, image),
    { code: "data-loss" },
  );
  assert.throws(() => parseResponse(completed("not-an-object"), image), {
    code: "data-loss",
  });
  assert.throws(
    () =>
      parseResponse(
        {
          status: "completed",
          output: [
            {
              type: "message",
              content: [{ type: "refusal", refusal: "provider-content" }],
            },
          ],
        },
        image,
      ),
    { code: "failed-precondition" },
  );
});
