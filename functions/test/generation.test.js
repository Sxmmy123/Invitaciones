import test from "node:test";
import assert from "node:assert/strict";
import {
  assertCurrentOrder,
  buildInvitationEditPrompt,
  createGenerateInvitationAlternatives,
  invitationImageData,
  nextGenerationQuota,
  validateGenerationInput,
} from "../src/generation.js";
import { createGenerationStore } from "../src/generation-store.js";

const details = {
  customerName: "PERSONA-QUE-HACE-EL-PEDIDO",
  phone: "+59170012345",
  graduate: "María Pérez",
  father: "José Pérez",
  mother: "Ana López",
  school: "Unidad Educativa Central",
  eventDate: "2026-12-20",
  eventTime: "14:20",
  venue: "Salón principal",
  address: "Avenida Central 123",
  reception: true,
  receptionVenue: "Salón Jardín",
  receptionAddress: "Calle Flores 30",
  sponsors: [{ type: "Torta", name: "Juana García" }],
  city: "La Paz",
  year: 2026,
  quantity: 50,
  notes: "NOTA-PRIVADA-NO-ENVIAR",
};
const input = {
  orderId: "cliente-uno",
  designId: "modelo-uno",
  expectedRevision: 2,
  expectedQuantity: 60,
  adjustments: "",
};
const order = {
  details,
  clientRevision: 2,
  requestedQuantity: 50,
  confirmedQuantity: 60,
  depositCents: 777777,
  adminNotes: "NOTA-ADMIN-PRIVADA",
};
const design = {
  name: "Flores",
  originalPath: "designs/modelo-uno/images/original.png",
  width: 1200,
  height: 1800,
  printWidthMm: 100,
  printHeightMm: 150,
  updatedAt: { seconds: 5, nanoseconds: 30 },
};
const image = {
  bytes: Buffer.from("png-fixture"),
  mime: "image/png",
  width: 1024,
  height: 1536,
};
const request = { auth: { uid: "admin" }, data: input };

function harness() {
  const documents = new Map([
    ["admins/admin", {}],
    ["admins/admin-dos", {}],
    [`orders/${input.orderId}`, structuredClone(order)],
    [`designs/${input.designId}`, structuredClone(design)],
  ]);
  let time = 2_000_000_000_000,
    sequence = 0,
    queue = Promise.resolve();
  const snapshot = (path) => ({
    exists: documents.has(path),
    data: () => structuredClone(documents.get(path)),
  });
  const db = {
    doc: (path) => ({ path }),
    runTransaction(callback) {
      // Serial in-memory commits simulate Firestore's conflict retries/atomicity.
      const run = queue.then(async () => {
        const writes = [];
        const result = await callback({
          get: async (ref) => snapshot(ref.path),
          set: (ref, data) => writes.push([ref.path, structuredClone(data)]),
          update: (ref, data) => {
            assert.ok(documents.has(ref.path));
            writes.push([
              ref.path,
              { ...documents.get(ref.path), ...structuredClone(data) },
            ]);
          },
        });
        for (const [path, data] of writes) documents.set(path, data);
        return result;
      });
      queue = run.catch(() => {});
      return run;
    },
  };
  const store = createGenerationStore({
    db,
    model: () => "gpt-image-2.6-sunburst",
    now: () => time,
    makeId: () => `generation-${++sequence}`,
    fromMillis: (ms) => ({
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1_000_000,
    }),
  });
  const files = new Map(),
    calls = { edit: 0, download: 0 };
  const deps = {
    ...store,
    async downloadImage(path) {
      calls.download++;
      assert.equal(path, design.originalPath);
      return image;
    },
    async edit(_image, prompt) {
      calls.edit++;
      assert.doesNotMatch(
        prompt,
        /NOTA-PRIVADA|NOTA-ADMIN|70012345|PERSONA-QUE|777777/,
      );
      return [image, image, image];
    },
    async saveImage(path, value) {
      files.set(path, value);
    },
  };
  return {
    documents,
    store,
    deps,
    files,
    calls,
    advance: (ms) => {
      time += ms;
    },
    generate: () => createGenerateInvitationAlternatives(deps)(request),
  };
}

test("input rejects extra URLs, invalid types, unsafe identifiers and excessive adjustments", () => {
  assert.deepEqual(
    validateGenerationInput({ ...input, adjustments: "  mueve el título  " }),
    { ...input, adjustments: "mueve el título" },
  );
  for (const bad of [
    null,
    { ...input, orderId: 123 },
    { ...input, designId: "../otro" },
    { ...input, imageUrl: "https://untrusted.example/image.png" },
    { ...input, expectedQuantity: 0 },
    { ...input, expectedRevision: -1 },
    { ...input, expectedRevision: 2 ** 54 },
    { ...input, adjustments: "x".repeat(1001) },
  ])
    assert.throws(() => validateGenerationInput(bad), {
      code: "invalid-argument",
    });
});

test("invitation projection keeps exact time and accents while excluding contact, notes and money", () => {
  const data = invitationImageData(details);
  assert.equal(data.eventTime, "14:20");
  assert.equal(data.eventDate, "20 de diciembre de 2026");
  assert.equal(data.graduate, "María Pérez");
  assert.deepEqual(data.sponsors, [{ type: "Torta", name: "Juana García" }]);
  for (const key of [
    "phone",
    "customerName",
    "notes",
    "quantity",
    "depositCents",
    "adminNotes",
  ])
    assert.equal(Object.hasOwn(data, key), false);
  const prompt = buildInvitationEditPrompt(details, "Quita el moño superior");
  assert.match(
    prompt,
    /TODOS|repetición|punteados|Hora: 14:20|Quita el moño superior/,
  );
  assert.match(prompt, /varias invitaciones en una sola/);
  assert.doesNotMatch(prompt, /70012345|PERSONA-QUE|NOTA-PRIVADA/);
  assert.equal(
    invitationImageData({ ...details, reception: false }).receptionVenue,
    "",
  );
});

test("image generation resolves same-place reception live without sending retained other-place details", () => {
  const data = {
    ...details,
    receptionSamePlace: true,
    receptionVenue: "OLD-PRIVATE-VENUE",
    receptionAddress: "OLD-PRIVATE-ADDRESS",
  };
  const projected = invitationImageData(data);
  assert.equal(projected.receptionSamePlace, true);
  assert.equal(projected.receptionVenue, details.venue);
  assert.equal(projected.receptionAddress, details.address);
  assert.equal(
    invitationImageData({ ...data, venue: "Nuevo Teatro" }).receptionVenue,
    "Nuevo Teatro",
  );
  const prompt = buildInvitationEditPrompt(data);
  assert.doesNotMatch(prompt, /OLD-PRIVATE-VENUE|OLD-PRIVATE-ADDRESS/);
  assert.match(prompt, /un solo bloque de datos generales/);
  assert.match(prompt, /no inventes otra fecha, otra hora/);
  assert.doesNotThrow(() =>
    assertCurrentOrder(
      {
        ...order,
        details: { ...data, receptionVenue: "", receptionAddress: "" },
      },
      input,
    ),
  );
});

test("generation retains explicit other-place legacy data and resolves only safe exact same-place legacy references", () => {
  const legacy = invitationImageData({
    ...details,
    receptionVenue: "En el mismo establecimiento",
    receptionAddress: "",
  });
  assert.equal(legacy.receptionSamePlace, true);
  assert.equal(legacy.receptionVenue, details.venue);
  assert.equal(legacy.receptionAddress, details.address);
  const other = invitationImageData(details);
  assert.equal(other.receptionSamePlace, false);
  assert.equal(other.receptionVenue, details.receptionVenue);
  assert.equal(other.receptionAddress, details.receptionAddress);
  const disabled = invitationImageData({
    ...details,
    reception: false,
    receptionSamePlace: true,
  });
  assert.equal(disabled.receptionSamePlace, false);
  assert.equal(disabled.receptionVenue, "");
  assert.equal(disabled.receptionAddress, "");
});

test("paid operations are blocked until all required fields are complete and snapshots match", () => {
  assert.doesNotThrow(() => assertCurrentOrder(order, input));
  for (const changed of [
    { ...order, clientRevision: 3 },
    { ...order, confirmedQuantity: 70 },
    { ...order, details: { ...details, address: "AB" } },
    { ...order, details: { ...details, eventTime: "24:00" } },
  ])
    assert.throws(() => assertCurrentOrder(changed, input), {
      code: "failed-precondition",
    });
});

test("quota counts attempts, rejects a rapid second charge and resets on UTC day change", () => {
  const now = 2_000_000_000_000;
  const first = nextGenerationQuota({}, now);
  assert.equal(first.dayCount, 1);
  assert.throws(() => nextGenerationQuota(first, now + 29_999), {
    code: "resource-exhausted",
  });
  assert.throws(
    () => nextGenerationQuota({ ...first, dayCount: 12 }, now + 60_000),
    { code: "resource-exhausted" },
  );
  assert.equal(
    nextGenerationQuota({ ...first, dayCount: 12 }, now + 86_400_000).dayCount,
    1,
  );
});

test("anonymous/client requests, deleting designs and incomplete orders never consume quota or call AI", async () => {
  const h = harness();
  await assert.rejects(
    createGenerateInvitationAlternatives(h.deps)({ data: input }),
    { code: "unauthenticated" },
  );
  await assert.rejects(
    createGenerateInvitationAlternatives(h.deps)({
      auth: { uid: "client" },
      data: input,
    }),
    { code: "permission-denied" },
  );
  h.documents.set(`designs/${input.designId}`, { ...design, deleting: true });
  await assert.rejects(h.generate(), { code: "failed-precondition" });
  h.documents.set(`designs/${input.designId}`, design);
  h.documents.set(`orders/${input.orderId}`, {
    ...order,
    details: { ...details, city: "" },
  });
  await assert.rejects(h.generate(), { code: "failed-precondition" });
  assert.equal(h.calls.edit, 0);
  assert.equal(h.calls.download, 0);
  assert.equal(h.documents.has("imageGenerationUsage/admin"), false);
});

test("two administrators requesting the same snapshot reserve only one paid attempt", async () => {
  const h = harness();
  const results = await Promise.allSettled([
    h.store.reserve("admin", input),
    h.store.reserve("admin-dos", input),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    results.find((r) => r.status === "rejected").reason.code,
    "already-exists",
  );
  assert.equal(
    [...h.documents.keys()].filter((path) =>
      path.startsWith("orderGenerations/"),
    ).length,
    1,
  );
  assert.equal(h.documents.get("imageGenerationUsage/admin").dayCount, 1);
  assert.equal(h.documents.has("imageGenerationUsage/admin-dos"), false);
});

test("successful generation persists exactly three private alternatives and caches double clicks for 90 seconds", async () => {
  const h = harness();
  const result = await h.generate();
  assert.deepEqual(
    Object.keys(result).sort(),
    [
      "generationId",
      "designId",
      "designName",
      "clientRevision",
      "confirmedQuantity",
      "printWidthMm",
      "printHeightMm",
      "alternatives",
    ].sort(),
  );
  assert.equal(result.confirmedQuantity, 60);
  assert.equal(result.alternatives.length, 3);
  assert.equal(h.files.size, 3);
  assert.equal(
    h.documents.get(`orderGenerations/${result.generationId}`).status,
    "completed",
  );
  assert.equal(
    h.documents.get(`orderGenerations/${result.generationId}`).orderId,
    input.orderId,
  );
  assert.ok(
    h.documents.get(`orderGenerations/${result.generationId}`).createdAt
      .seconds,
  );
  for (const alternative of result.alternatives)
    assert.equal(
      alternative.path,
      `orders/${input.orderId}/alternatives/${result.generationId}/${alternative.id}.png`,
    );
  assert.deepEqual(await h.generate(), result);
  assert.equal(h.calls.edit, 1);
  assert.equal(h.documents.get("imageGenerationUsage/admin").dayCount, 1);
  h.advance(90_001);
  assert.notEqual((await h.generate()).generationId, result.generationId);
  assert.equal(h.calls.edit, 2);
});

test("the generation handler completes all three images with both addresses blank in every reception mode", async () => {
  for (const mode of [
    { reception: false },
    { reception: true, receptionSamePlace: true },
    { reception: true, receptionSamePlace: false },
  ]) {
    const h = harness();
    h.documents.set(`orders/${input.orderId}`, {
      ...order,
      details: { ...details, ...mode, address: "", receptionAddress: "" },
    });
    const edit = h.deps.edit;
    h.deps.edit = async (image, prompt) => {
      assert.match(prompt, /"address":""/);
      assert.match(prompt, /"receptionAddress":""/);
      assert.match(prompt, /omite por completo esa dirección desconocida/);
      assert.match(prompt, /Nunca inventes una dirección/);
      return edit(image, prompt);
    };
    const result = await h.generate();
    assert.equal(result.alternatives.length, 3);
    assert.equal(h.files.size, 3);
    assert.equal(h.calls.edit, 1);
    assert.equal(
      h.documents.get(`orderGenerations/${result.generationId}`).status,
      "completed",
    );
    assert.equal(
      h.documents.get(`orders/${input.orderId}`).details.address,
      "",
    );
    assert.equal(
      h.documents.get(`orders/${input.orderId}`).details.receptionAddress,
      "",
    );
  }
});

test("blank addresses do not bypass required venue, reception venue or city before the handler charges quota", async () => {
  for (const invalid of [
    { venue: "" },
    { reception: true, receptionSamePlace: false, receptionVenue: "" },
    { city: "" },
  ]) {
    const h = harness();
    h.documents.set(`orders/${input.orderId}`, {
      ...order,
      details: { ...details, address: "", receptionAddress: "", ...invalid },
    });
    await assert.rejects(h.generate(), { code: "failed-precondition" });
    assert.equal(h.calls.edit, 0);
    assert.equal(h.calls.download, 0);
    assert.equal(h.documents.has("imageGenerationUsage/admin"), false);
    assert.equal(h.files.size, 0);
  }
});

test("order changes during download stop before spending on AI", async () => {
  const h = harness();
  h.deps.downloadImage = async () => {
    h.documents.set(`orders/${input.orderId}`, { ...order, clientRevision: 3 });
    return image;
  };
  await assert.rejects(h.generate(), { code: "failed-precondition" });
  assert.equal(h.calls.edit, 0);
  assert.equal(h.files.size, 0);
  assert.equal(
    h.documents.get("orderGenerations/generation-1").status,
    "failed",
  );
});

test("changed revision, quantity, design or admin membership during AI prevents any successful/partial result", async () => {
  const changes = [
    (h) =>
      h.documents.set(`orders/${input.orderId}`, {
        ...order,
        clientRevision: 3,
      }),
    (h) =>
      h.documents.set(`orders/${input.orderId}`, {
        ...order,
        confirmedQuantity: 70,
      }),
    (h) =>
      h.documents.set(`designs/${input.designId}`, {
        ...design,
        updatedAt: { seconds: 6, nanoseconds: 0 },
      }),
    (h) =>
      h.documents.set(`designs/${input.designId}`, {
        ...design,
        deleting: true,
      }),
    (h) => h.documents.delete("admins/admin"),
  ];
  for (const change of changes) {
    const h = harness();
    h.deps.edit = async () => {
      change(h);
      return [image, image, image];
    };
    await assert.rejects(h.generate());
    assert.equal(h.files.size, 0);
    assert.equal(
      h.documents.get("orderGenerations/generation-1").status,
      "failed",
    );
  }
});

test("a change during Storage upload fails the final transaction and retains files without publishing partial success", async () => {
  const h = harness();
  h.deps.saveImage = async (path, value) => {
    h.files.set(path, value);
    h.documents.set(`orders/${input.orderId}`, {
      ...order,
      confirmedQuantity: 75,
    });
  };
  await assert.rejects(h.generate(), { code: "failed-precondition" });
  assert.equal(h.files.size, 3);
  const record = h.documents.get("orderGenerations/generation-1");
  assert.equal(record.status, "failed");
  assert.equal(record.alternatives, undefined);
});

test("partial provider output never uploads and failed locks allow an explicit later retry", async () => {
  const h = harness();
  h.deps.edit = async () => [image, image];
  await assert.rejects(h.generate(), { code: "data-loss" });
  assert.equal(h.files.size, 0);
  assert.equal(h.documents.get("imageGenerationUsage/admin").dayCount, 1);
  h.advance(60_000);
  h.deps.edit = async () => [image, image, image];
  assert.equal((await h.generate()).alternatives.length, 3);
  assert.equal(h.documents.get("imageGenerationUsage/admin").dayCount, 2);
});

test("an expired worker cannot finish or mark its replacement as failed", async () => {
  const h = harness();
  const first = await h.store.reserve("admin", input);
  h.advance(10 * 60_000 + 1);
  const second = await h.store.reserve("admin", input);
  await assert.rejects(h.store.ensureCurrent(first), {
    code: "already-exists",
  });
  await h.store.fail(first, "internal");
  assert.equal(
    h.documents.get(`generationLocks/${second.lockKey}`).generationId,
    second.generationId,
  );
  assert.equal(
    h.documents.get(`generationLocks/${second.lockKey}`).status,
    "pending",
  );
});
