import test, { mock } from "node:test";
import assert from "node:assert/strict";

// Use only in-memory transaction doubles: this process never accesses a project.
process.env.GCLOUD_PROJECT = "demo-invita";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-invita",
  storageBucket: "demo-invita.firebasestorage.app",
});
const { analyzeDesign } = await import("../src/index.js");
const { getFirestore } = await import("firebase-admin/firestore");
const db = getFirestore();

test("the actual callable rejects anonymous requests before accessing Firestore", async () => {
  const stub = mock.method(db, "runTransaction", async () =>
    assert.fail("must not access database"),
  );
  try {
    await assert.rejects(
      analyzeDesign.run({ auth: undefined, data: { designId: "one" } }),
      { code: "unauthenticated" },
    );
    assert.equal(stub.mock.callCount(), 0);
  } finally {
    stub.mock.restore();
  }
});

test("the actual callable checks Firestore administrator membership on each request", async () => {
  const paths = [];
  const stub = mock.method(db, "runTransaction", async (run) =>
    run({
      get: async (ref) => {
        paths.push(ref.path);
        return { exists: false };
      },
      set: () => assert.fail("non-admin may not consume quota"),
    }),
  );
  try {
    for (let i = 0; i < 2; i++)
      await assert.rejects(
        analyzeDesign.run({
          auth: { uid: "client" },
          data: { designId: "one" },
        }),
        { code: "permission-denied" },
      );
    assert.deepEqual(paths, ["admins/client", "admins/client"]);
  } finally {
    stub.mock.restore();
  }
});

test("an exhausted administrator quota stops before any image or OpenAI access", async () => {
  const now = Date.now();
  const stub = mock.method(db, "runTransaction", async (run) =>
    run({
      get: async (ref) =>
        ref.path.startsWith("admins/")
          ? { exists: true }
          : {
              data: () => ({
                day: Math.floor(now / 86_400_000),
                dayCount: 40,
                lastAt: now - 60_000,
              }),
            },
      set: () => assert.fail("exhausted quota may not advance"),
    }),
  );
  try {
    await assert.rejects(
      analyzeDesign.run({ auth: { uid: "admin" }, data: { designId: "one" } }),
      { code: "resource-exhausted" },
    );
  } finally {
    stub.mock.restore();
  }
});

test("unexpected infrastructure details never leak through the callable error", async () => {
  const stub = mock.method(db, "runTransaction", async () => {
    throw new Error("sensitive-infrastructure-fixture");
  });
  try {
    await assert.rejects(
      analyzeDesign.run({ auth: { uid: "admin" }, data: { designId: "one" } }),
      (error) => {
        assert.equal(error.code, "internal");
        assert.doesNotMatch(error.message, /sensitive-infrastructure-fixture/);
        return true;
      },
    );
  } finally {
    stub.mock.restore();
  }
});
