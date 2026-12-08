import test, { mock } from "node:test";
import assert from "node:assert/strict";

// Use only in-memory transaction doubles: this process never accesses a project.
process.env.GCLOUD_PROJECT = "demo-invita";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-invita",
  storageBucket: "demo-invita.firebasestorage.app",
});
const {
  analyzeDesign,
  generateInvitationAlternatives,
  createAdministrator,
  deleteManagedUser,
} = await import("../src/index.js");
const { getFirestore } = await import("firebase-admin/firestore");
const db = getFirestore();
const { getAuth } = await import("firebase-admin/auth");
const authAdmin = getAuth();

test("management callables reject unauthenticated requests and do not bind an API secret", async () => {
  const authStub = mock.method(authAdmin, "getUser", async () =>
    assert.fail("must not access Auth"),
  );
  const dbStub = mock.method(db, "runTransaction", async () =>
    assert.fail("must not access Firestore"),
  );
  try {
    for (const callable of [createAdministrator, deleteManagedUser]) {
      await assert.rejects(callable.run({ data: {} }), {
        code: "unauthenticated",
      });
      assert.equal(callable.__endpoint.timeoutSeconds, 120);
      assert.equal(
        callable.__endpoint.secretEnvironmentVariables?.length || 0,
        0,
      );
    }
  } finally {
    authStub.mock.restore();
    dbStub.mock.restore();
  }
});

test("management callable verifies current Auth and Firestore membership without leaking provider details", async () => {
  const authStub = mock.method(authAdmin, "getUser", async (uid) => ({
    uid,
    disabled: false,
    email: "client@example.com",
  }));
  const dbStub = mock.method(db, "runTransaction", async (callback) =>
    callback({
      get: async () => ({ exists: false }),
    }),
  );
  try {
    await assert.rejects(
      createAdministrator.run({
        auth: { uid: "client" },
        data: {
          name: "Persona Nueva",
          email: "new@example.com",
          password: "fixture-password",
        },
      }),
      { code: "permission-denied" },
    );
    await assert.rejects(
      deleteManagedUser.run({
        auth: { uid: "client" },
        data: { uid: "target" },
      }),
      { code: "permission-denied" },
    );
  } finally {
    authStub.mock.restore();
    dbStub.mock.restore();
  }
  const failure = mock.method(authAdmin, "getUser", async () => {
    throw new Error("private-auth-fixture-password");
  });
  try {
    await assert.rejects(
      createAdministrator.run({ auth: { uid: "admin" }, data: {} }),
      (error) => {
        assert.equal(error.code, "unavailable");
        assert.doesNotMatch(error.message, /private-auth|fixture-password/);
        return true;
      },
    );
  } finally {
    failure.mock.restore();
  }
});

const generationInput = {
  orderId: "cliente-uno",
  designId: "uno",
  expectedRevision: 0,
  expectedQuantity: 50,
};

test("the exported generation callable rejects anonymous requests before Firestore access", async () => {
  const stub = mock.method(db, "runTransaction", async () =>
    assert.fail("must not access database"),
  );
  try {
    await assert.rejects(
      generateInvitationAlternatives.run({ data: generationInput }),
      { code: "unauthenticated" },
    );
    assert.equal(stub.mock.callCount(), 0);
  } finally {
    stub.mock.restore();
  }
});

test("the exported generation callable checks current admin membership and never exposes infrastructure errors", async () => {
  const paths = [];
  const stub = mock.method(db, "runTransaction", async (callback) =>
    callback({
      get: async (ref) => {
        paths.push(ref.path);
        return { exists: false };
      },
      set: () => assert.fail("non-admin must not consume quota"),
    }),
  );
  try {
    await assert.rejects(
      generateInvitationAlternatives.run({
        auth: { uid: "client" },
        data: generationInput,
      }),
      { code: "permission-denied" },
    );
    assert.ok(paths.includes("admins/client"));
  } finally {
    stub.mock.restore();
  }
  const failing = mock.method(db, "runTransaction", async () => {
    throw new Error("private-infrastructure-fixture");
  });
  try {
    await assert.rejects(
      generateInvitationAlternatives.run({
        auth: { uid: "admin" },
        data: generationInput,
      }),
      (error) => {
        assert.equal(error.code, "internal");
        assert.doesNotMatch(error.message, /private-infrastructure-fixture/);
        return true;
      },
    );
  } finally {
    failing.mock.restore();
  }
});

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
