import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
process.env.PRIMARY_OWNER_EMAIL = "propietario@example.com";
const { createManagedUserHandlers } = await import("../src/managed-users.js");
const {
  isOwnerIdentity,
  validateCreateAdministrator,
  validateDeleteManagedUser,
} = await import("../src/managed-user-validation.js");

const input = {
  name: "Juana García",
  email: "juana@example.com",
  password: "  fixture-password  ",
};
const createRequest = (actor = "admin", data = input) => ({
  auth: { uid: actor },
  data,
});
const deleteRequest = (uid, actor = "admin") => ({
  auth: { uid: actor },
  data: { uid },
});
const authError = (code) =>
  Object.assign(new Error(`sensitive-fixture-${code}`), { code });

function harness() {
  let time = 2_000_000_000_000,
    sequence = 0,
    queue = Promise.resolve();
  const transactionContext = new AsyncLocalStorage();
  const documents = new Map(),
    accounts = new Map(),
    credentials = new Map();
  const hooks = {},
    calls = { create: [], update: [], delete: [], get: [] };
  function account(uid, email = `${uid}@example.com`, extra = {}) {
    const value = {
      uid,
      email,
      displayName: "Persona Existente",
      disabled: false,
      metadata: { creationTime: new Date(time - 60_000).toUTCString() },
      ...extra,
    };
    accounts.set(uid, value);
    return value;
  }
  function profile(uid, kind = "team", email = `${uid}@example.com`) {
    documents.set(`users/${uid}`, {
      name: "Persona Existente",
      email,
      kind,
      enabled: true,
      createdAt: { seconds: 10, nanoseconds: 0 },
    });
  }
  function member(uid, role = "admin", email = `${uid}@example.com`) {
    documents.set(`admins/${uid}`, {
      name: "Persona Existente",
      email,
      role,
      createdBy: "owner",
      createdAt: { seconds: 10, nanoseconds: 0 },
    });
  }
  account("owner", "propietario@example.com");
  profile("owner", "team", "propietario@example.com");
  member("owner", "owner", "propietario@example.com");
  account("admin");
  profile("admin");
  member("admin");
  account("client");
  profile("client", "client");
  const ref = (path) => ({ path });
  const snapshot = (path) => ({
    ref: ref(path),
    exists: documents.has(path),
    data: () => structuredClone(documents.get(path)),
  });
  const db = {
    doc: ref,
    collection: (path) => ({
      limit: (limit) => ({ query: true, path, limit }),
    }),
    runTransaction(callback) {
      const operation = queue.then(async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const writes = [];
          const result = await transactionContext.run(true, () =>
            callback({
              get: async (reference) => {
                assert.equal(writes.length, 0, "all reads must precede writes");
                if (!reference.query) return snapshot(reference.path);
                const depth = reference.path.split("/").length + 1;
                const docs = [...documents.keys()]
                  .filter(
                    (path) =>
                      path.startsWith(reference.path + "/") &&
                      path.split("/").length === depth,
                  )
                  .slice(0, reference.limit)
                  .map(snapshot);
                return { docs };
              },
              set: (reference, data) =>
                writes.push({
                  type: "set",
                  path: reference.path,
                  data: structuredClone(data),
                }),
              update: (reference, data) =>
                writes.push({
                  type: "update",
                  path: reference.path,
                  data: structuredClone(data),
                }),
              delete: (reference) =>
                writes.push({ type: "delete", path: reference.path }),
            }),
          );
          if (attempt === 0 && (await hooks.retry?.(writes))) continue;
          await hooks.beforeCommit?.(writes);
          for (const write of writes) {
            if (write.type === "delete") documents.delete(write.path);
            else if (write.type === "set")
              documents.set(write.path, write.data);
            else {
              assert.ok(
                documents.has(write.path),
                `update missing ${write.path}`,
              );
              documents.set(write.path, {
                ...documents.get(write.path),
                ...write.data,
              });
            }
          }
          await hooks.afterCommit?.(writes);
          return result;
        }
      });
      queue = operation.catch(() => {});
      return operation;
    },
  };
  const authAdmin = {
    async getUser(uid) {
      assert.notEqual(
        transactionContext.getStore(),
        true,
        "Auth must never run in retried transactions",
      );
      calls.get.push(uid);
      await hooks.beforeGet?.(uid);
      if (!accounts.has(uid)) throw authError("auth/user-not-found");
      return structuredClone(accounts.get(uid));
    },
    async createUser(values) {
      assert.notEqual(transactionContext.getStore(), true);
      calls.create.push(structuredClone(values));
      await hooks.beforeCreate?.(values);
      if (accounts.has(values.uid)) throw authError("auth/uid-already-exists");
      if (
        [...accounts.values()].some(
          (user) => user.email.toLowerCase() === values.email.toLowerCase(),
        )
      )
        throw authError("auth/email-already-exists");
      const { password, ...user } = values;
      account(user.uid, user.email, {
        ...user,
        metadata: { creationTime: new Date(time).toUTCString() },
      });
      credentials.set(user.uid, password);
      await hooks.afterCreate?.(values);
      return structuredClone(accounts.get(user.uid));
    },
    async updateUser(uid, values) {
      assert.notEqual(transactionContext.getStore(), true);
      calls.update.push({ uid, ...structuredClone(values) });
      await hooks.beforeUpdate?.(uid, values);
      if (!accounts.has(uid)) throw authError("auth/user-not-found");
      Object.assign(accounts.get(uid), values);
      await hooks.afterUpdate?.(uid, values);
      return structuredClone(accounts.get(uid));
    },
    async deleteUser(uid) {
      assert.notEqual(transactionContext.getStore(), true);
      calls.delete.push(uid);
      await hooks.beforeDelete?.(uid);
      if (!accounts.has(uid)) throw authError("auth/user-not-found");
      accounts.delete(uid);
      credentials.delete(uid);
      await hooks.afterDelete?.(uid);
    },
  };
  const api = createManagedUserHandlers({
    db,
    authAdmin,
    now: () => time,
    makeId: () => `operation-${++sequence}`,
    fromMillis: (ms) => ({
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1_000_000,
    }),
  });
  return {
    ...api,
    documents,
    accounts,
    credentials,
    account,
    profile,
    member,
    hooks,
    calls,
    advance: (ms) => {
      time += ms;
    },
  };
}

const creationJobs = (h) =>
  [...h.documents.entries()].filter(([path]) =>
    path.startsWith("administratorCreations/"),
  );

test("validation normalizes names/email and preserves the exact password without accepting role/URL injection", () => {
  assert.deepEqual(
    validateCreateAdministrator({
      ...input,
      name: "  Juana   García  ",
      email: "  JUANA@Example.COM ",
    }),
    input,
  );
  for (const bad of [
    null,
    { ...input, name: "Juana" },
    { ...input, name: "x".repeat(101) },
    { ...input, name: "Juan\u0000 Pérez" },
    { ...input, email: "no@email" },
    { ...input, email: "cliente.any@acceso.invita.invalid" },
    { ...input, password: "1234567" },
    { ...input, password: "x".repeat(129) },
    { ...input, role: "owner" },
    { ...input, uid: "existing" },
  ])
    assert.throws(() => validateCreateAdministrator(bad), {
      code: "invalid-argument",
    });
  assert.throws(
    () =>
      validateCreateAdministrator({
        ...input,
        email: " PROPIETARIO@EXAMPLE.COM ",
      }),
    { code: "already-exists" },
  );
  assert.equal(
    validateDeleteManagedUser({ uid: "client_1-ab" }),
    "client_1-ab",
  );
  for (const bad of [
    null,
    { uid: "../owner" },
    { uid: "client", role: "owner" },
    { uid: 123 },
  ])
    assert.throws(() => validateDeleteManagedUser(bad), {
      code: "invalid-argument",
    });
  assert.equal(isOwnerIdentity({ role: "owner" }), true);
  assert.equal(isOwnerIdentity({ email: " PROPIETARIO@EXAMPLE.COM " }), true);
});

test("unauthenticated, client, disabled and tombstoned actors cannot manage users", async () => {
  const h = harness();
  await assert.rejects(h.createAdministrator({ data: input }), {
    code: "unauthenticated",
  });
  await assert.rejects(h.deleteManagedUser({ data: { uid: "client" } }), {
    code: "unauthenticated",
  });
  await assert.rejects(h.createAdministrator(createRequest("client")), {
    code: "permission-denied",
  });
  h.accounts.get("admin").disabled = true;
  await assert.rejects(h.createAdministrator(createRequest()), {
    code: "permission-denied",
  });
  h.accounts.get("admin").disabled = false;
  h.documents.set("managedUserDeletions/admin", { status: "pending" });
  await assert.rejects(h.deleteManagedUser(deleteRequest("client")), {
    code: "permission-denied",
  });
  assert.equal(h.calls.create.length + h.calls.delete.length, 0);
});

test("creation enables only the new account after atomically storing the team profile and admin role", async () => {
  const h = harness();
  const actorBefore = structuredClone(h.accounts.get("admin"));
  h.hooks.beforeUpdate = (uid, values) => {
    assert.deepEqual(values, { disabled: false });
    assert.equal(h.documents.get(`users/${uid}`).kind, "team");
    assert.equal(h.documents.get(`admins/${uid}`).role, "admin");
    assert.equal(h.accounts.get(uid).disabled, true);
  };
  const result = await h.createAdministrator(createRequest());
  assert.deepEqual(result, {
    uid: "adm_operation1",
    name: input.name,
    email: input.email,
  });
  assert.equal(h.accounts.get(result.uid).disabled, false);
  assert.equal(h.credentials.get(result.uid), input.password);
  assert.equal(h.documents.get(`users/${result.uid}`).enabled, true);
  assert.equal(h.documents.get(`admins/${result.uid}`).createdBy, "admin");
  assert.deepEqual(h.accounts.get("admin"), actorBefore);
  assert.doesNotMatch(
    JSON.stringify([...h.documents.values()]),
    /fixture-password|password/,
  );
  assert.deepEqual(h.calls.update, [{ uid: result.uid, disabled: false }]);
});

test("existing email or UID never changes its password/profile or grants it administrator", async () => {
  for (const collision of ["email", "uid"]) {
    const h = harness(),
      uid = collision === "email" ? "existing" : "adm_operation1";
    h.account(uid, collision === "email" ? input.email : "another@example.com");
    h.credentials.set(uid, "existing-fixture-password");
    const existingAccount = structuredClone(h.accounts.get(uid));
    await assert.rejects(h.createAdministrator(createRequest()), {
      code: "already-exists",
    });
    assert.deepEqual(h.accounts.get(uid), existingAccount);
    assert.equal(h.credentials.get(uid), "existing-fixture-password");
    assert.equal(h.documents.has(`admins/${uid}`), false);
    assert.equal(h.calls.update.length + h.calls.delete.length, 0);
  }
});

test("concurrent clicks for one email create exactly one account", async () => {
  const h = harness();
  const results = await Promise.allSettled([
    h.createAdministrator(createRequest()),
    h.createAdministrator(createRequest()),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.find((result) => result.status === "rejected").reason.code,
    "already-exists",
  );
  assert.equal(h.calls.create.length, 1);
});

test("creation acknowledges lost Auth create/enable replies and lost Firestore provision/reservation replies without duplicating", async () => {
  for (const stage of [
    "auth-create",
    "auth-create-collision",
    "auth-enable",
    "reserve",
    "provision",
    "finish",
  ]) {
    const h = harness();
    let failed = false;
    if (stage.startsWith("auth-create"))
      h.hooks.afterCreate = () => {
        throw authError(
          stage.endsWith("collision")
            ? "auth/email-already-exists"
            : "auth/internal-error",
        );
      };
    if (stage === "auth-enable")
      h.hooks.afterUpdate = () => {
        throw authError("auth/internal-error");
      };
    h.hooks.afterCommit = (writes) => {
      if (failed) return;
      const match =
        stage === "reserve"
          ? writes.some((write) => write.data?.phase === "reserved")
          : stage === "provision"
            ? writes.some((write) => write.data?.phase === "provisioned")
            : stage === "finish" &&
              writes.some((write) => write.data?.status === "completed");
      if (match) {
        failed = true;
        throw new Error("lost write acknowledgement");
      }
    };
    const result = await h.createAdministrator(createRequest());
    assert.equal(h.accounts.get(result.uid).disabled, false, stage);
    assert.equal(h.calls.create.length, 1, stage);
    assert.equal(h.calls.delete.length, 0, stage);
  }
});

test("retriable transactions do not repeat Auth operations and recheck revocation before provisioning", async () => {
  const h = harness();
  let retried = false;
  h.hooks.retry = (writes) => {
    if (
      !retried &&
      writes.some((write) => write.data?.phase === "provisioned")
    ) {
      retried = true;
      h.documents.delete("admins/admin");
      return true;
    }
    return false;
  };
  await assert.rejects(h.createAdministrator(createRequest()), {
    code: "permission-denied",
  });
  assert.equal(h.calls.create.length, 1);
  assert.equal(h.accounts.has("adm_operation1"), false);
  assert.equal(h.documents.has("admins/adm_operation1"), false);
  assert.equal(h.documents.has("users/adm_operation1"), false);
});

test("disabled actor after Auth creation causes rollback only of that new disabled account", async () => {
  const h = harness();
  h.hooks.afterCreate = () => {
    h.accounts.get("admin").disabled = true;
  };
  await assert.rejects(h.createAdministrator(createRequest()), {
    code: "permission-denied",
  });
  assert.deepEqual(h.calls.delete, ["adm_operation1"]);
  assert.ok(h.accounts.has("admin"));
});

test("failed enable rolls back the new account and allows a fresh password on explicit retry", async () => {
  const h = harness();
  h.hooks.beforeUpdate = () => {
    throw authError("auth/internal-error");
  };
  await assert.rejects(h.createAdministrator(createRequest()), {
    code: "unavailable",
  });
  assert.equal(h.accounts.has("adm_operation1"), false);
  assert.equal(h.documents.has("admins/adm_operation1"), false);
  assert.equal(h.documents.has("users/adm_operation1"), false);
  assert.equal(creationJobs(h)[0][1].status, "failed");
  delete h.hooks.beforeUpdate;
  const result = await h.createAdministrator(
    createRequest("admin", { ...input, password: "new-fixture-password" }),
  );
  assert.notEqual(result.uid, "adm_operation1");
  assert.equal(h.credentials.get(result.uid), "new-fixture-password");
});

test("failed compensation retains the original UID and a retry safely cleans it before creating a replacement", async () => {
  const h = harness();
  h.hooks.beforeUpdate = () => {
    throw authError("auth/internal-error");
  };
  h.hooks.beforeDelete = () => {
    throw authError("auth/internal-error");
  };
  await assert.rejects(h.createAdministrator(createRequest()), {
    code: "unavailable",
  });
  assert.equal(creationJobs(h)[0][1].status, "cleanupPending");
  assert.equal(h.accounts.get("adm_operation1").disabled, true);
  delete h.hooks.beforeUpdate;
  delete h.hooks.beforeDelete;
  const result = await h.createAdministrator(createRequest());
  assert.equal(h.accounts.has("adm_operation1"), false);
  assert.equal(h.accounts.get(result.uid).disabled, false);
});

test("deletion rejects self, every owner role and primary owner email in any trusted source", async () => {
  const h = harness();
  await assert.rejects(h.deleteManagedUser(deleteRequest("admin")), {
    code: "failed-precondition",
  });
  await assert.rejects(h.deleteManagedUser(deleteRequest("owner")), {
    code: "failed-precondition",
  });
  for (const source of ["member", "profile", "auth"]) {
    const target = `protected-${source}`;
    h.account(target);
    h.profile(target);
    h.member(target);
    if (source === "member") h.documents.get(`admins/${target}`).role = "owner";
    if (source === "profile")
      h.documents.get(`users/${target}`).email = "PROPIETARIO@EXAMPLE.COM";
    if (source === "auth")
      h.accounts.get(target).email = "propietario@example.com";
    await assert.rejects(h.deleteManagedUser(deleteRequest(target, "owner")), {
      code: "failed-precondition",
    });
    assert.equal(h.documents.has(`managedUserDeletions/${target}`), false);
  }
  assert.equal(h.calls.delete.length, 0);
});

test("regular admins delete clients/team, while only an owner may delete an administrator", async () => {
  const h = harness();
  h.account("other-admin");
  h.profile("other-admin");
  h.member("other-admin");
  await assert.rejects(h.deleteManagedUser(deleteRequest("other-admin")), {
    code: "permission-denied",
  });
  h.hooks.beforeDelete = (uid) => {
    assert.equal(h.documents.has(`admins/${uid}`), false);
    assert.equal(h.documents.get(`users/${uid}`).enabled, false);
    assert.equal(h.documents.get(`users/${uid}`).deleting, true);
    assert.equal(
      h.documents.get(`managedUserDeletions/${uid}`).status,
      "pending",
    );
  };
  assert.deepEqual(
    await h.deleteManagedUser(deleteRequest("other-admin", "owner")),
    { uid: "other-admin", deleted: true },
  );
  assert.deepEqual(await h.deleteManagedUser(deleteRequest("client")), {
    uid: "client",
    deleted: true,
  });
  h.account("team");
  h.profile("team");
  assert.deepEqual(await h.deleteManagedUser(deleteRequest("team")), {
    uid: "team",
    deleted: true,
  });
});

test("deletion preserves every order, financial field, design, artwork, usage and generation while paging only target receipts", async () => {
  const h = harness();
  h.account("target");
  h.profile("target");
  h.member("target");
  const preserved = new Map([
    ["orders/customer-order", { ownerId: "target", depositCents: 12345 }],
    ["designs/design-one", { createdBy: "target" }],
    [
      "orderArtwork/customer-order",
      { createdBy: "target", path: "private.png" },
    ],
    [
      "orderGenerations/generation-one",
      { createdBy: "target", orderId: "customer-order" },
    ],
    [
      "designUsage/design-one/orders/customer-order",
      { orderId: "customer-order" },
    ],
    ["admins/admin/editReceipts/other", { revision: 1 }],
  ]);
  for (const [path, value] of preserved)
    h.documents.set(path, structuredClone(value));
  for (let index = 0; index < 405; index++)
    h.documents.set(`admins/target/editReceipts/order-${index}`, {
      revision: 1,
    });
  assert.deepEqual(
    await h.deleteManagedUser(deleteRequest("target", "owner")),
    { uid: "target", deleted: true },
  );
  for (const [path, value] of preserved)
    assert.deepEqual(h.documents.get(path), value);
  assert.equal(
    [...h.documents.keys()].filter((path) => path.startsWith("admins/target/"))
      .length,
    0,
  );
  assert.equal(h.documents.has("users/target"), false);
  assert.equal(h.accounts.has("target"), false);
  assert.equal(
    h.documents.get("managedUserDeletions/target").status,
    "completed",
  );
  assert.equal(
    h.documents.get("managedUserDeletions/target").targetWasAdmin,
    true,
  );
});

test("Auth deletion failures remain disabled/pending, and admin retries cannot bypass the original owner-only target role", async () => {
  const h = harness();
  h.account("target");
  h.profile("target");
  h.member("target");
  h.hooks.beforeDelete = () => {
    throw authError("auth/internal-error");
  };
  await assert.rejects(h.deleteManagedUser(deleteRequest("target", "owner")), {
    code: "unavailable",
  });
  assert.equal(h.documents.has("admins/target"), false);
  assert.equal(h.documents.get("users/target").enabled, false);
  assert.equal(h.documents.get("managedUserDeletions/target").leaseUntil, 0);
  await assert.rejects(h.deleteManagedUser(deleteRequest("target")), {
    code: "permission-denied",
  });
  delete h.hooks.beforeDelete;
  assert.deepEqual(
    await h.deleteManagedUser(deleteRequest("target", "owner")),
    { uid: "target", deleted: true },
  );
  const deleteCalls = h.calls.delete.length;
  assert.deepEqual(
    await h.deleteManagedUser(deleteRequest("target", "owner")),
    { uid: "target", deleted: true },
  );
  assert.equal(h.calls.delete.length, deleteCalls);
});

test("missing Auth on retry is successful but a re-created UID with another creation time is protected", async () => {
  const h = harness();
  let fail = true;
  h.hooks.beforeCommit = (writes) => {
    if (fail && writes.some((write) => write.data?.status === "completed")) {
      fail = false;
      throw new Error("storage unavailable");
    }
  };
  await assert.rejects(h.deleteManagedUser(deleteRequest("client")), {
    code: "unavailable",
  });
  assert.equal(h.accounts.has("client"), false);
  h.account("client", "new@example.com", {
    metadata: { creationTime: "Mon, 01 Jan 2035 00:00:00 GMT" },
  });
  await assert.rejects(h.deleteManagedUser(deleteRequest("client")), {
    code: "failed-precondition",
  });
  assert.equal(h.accounts.has("client"), true);
  h.accounts.delete("client");
  assert.deepEqual(await h.deleteManagedUser(deleteRequest("client")), {
    uid: "client",
    deleted: true,
  });
  assert.equal(h.calls.delete.length, 1);
});

test("lost Auth delete acknowledgement and reservation/final commit replies reconcile without deleting twice", async () => {
  for (const stage of ["auth", "reserve", "finish"]) {
    const h = harness();
    let failed = false;
    if (stage === "auth")
      h.hooks.afterDelete = () => {
        throw authError("auth/internal-error");
      };
    h.hooks.afterCommit = (writes) => {
      if (failed) return;
      const match =
        stage === "reserve"
          ? writes.some((write) => write.data?.phase === "access-revoked")
          : stage === "finish" &&
            writes.some((write) => write.data?.status === "completed");
      if (match) {
        failed = true;
        throw new Error("lost acknowledgement");
      }
    };
    assert.deepEqual(
      await h.deleteManagedUser(deleteRequest("client")),
      { uid: "client", deleted: true },
      stage,
    );
    assert.equal(h.calls.delete.length, 1, stage);
    assert.equal(
      h.documents.get("managedUserDeletions/client").status,
      "completed",
      stage,
    );
  }
});

test("concurrent delete clicks perform one Auth deletion", async () => {
  const h = harness();
  const results = await Promise.allSettled([
    h.deleteManagedUser(deleteRequest("client")),
    h.deleteManagedUser(deleteRequest("client")),
  ]);
  assert.ok(results.some((result) => result.status === "fulfilled"));
  for (const result of results)
    if (result.status === "rejected")
      assert.equal(result.reason.code, "already-exists");
  assert.equal(h.calls.delete.length, 1);
});

test("actor revocation and target promotions racing deletion are checked again before Auth deletion", async () => {
  for (const change of ["revoke-actor", "promote-admin", "promote-owner"]) {
    const h = harness();
    let changed = false;
    h.hooks.afterCommit = (writes) => {
      if (
        !changed &&
        writes.some((write) => write.data?.phase === "access-revoked")
      ) {
        changed = true;
        if (change === "revoke-actor") h.documents.delete("admins/admin");
        else h.member("client", change === "promote-owner" ? "owner" : "admin");
      }
    };
    await assert.rejects(h.deleteManagedUser(deleteRequest("client")), {
      code:
        change === "promote-owner"
          ? "failed-precondition"
          : "permission-denied",
    });
    assert.equal(h.calls.delete.length, 0);
    assert.equal(h.accounts.has("client"), true);
  }
});

test("a completed administrator deletion permits recreation with the same email and a fresh UID/password", async () => {
  const h = harness();
  const first = await h.createAdministrator(createRequest());
  await h.deleteManagedUser(deleteRequest(first.uid, "owner"));
  const second = await h.createAdministrator(
    createRequest("admin", {
      ...input,
      password: "replacement-fixture-password",
    }),
  );
  assert.notEqual(second.uid, first.uid);
  assert.equal(h.credentials.get(second.uid), "replacement-fixture-password");
  assert.equal(
    h.documents.get(`managedUserDeletions/${first.uid}`).status,
    "completed",
  );
});

test("creation can be repeated after completed deletion even if its old final-status update was lost", async () => {
  const h = harness();
  let failed = false;
  h.hooks.beforeCommit = (writes) => {
    if (
      !failed &&
      writes.some(
        (write) =>
          write.path.startsWith("administratorCreations/") &&
          write.data?.status === "completed",
      )
    ) {
      failed = true;
      throw new Error("lost final creation status update");
    }
  };
  const first = await h.createAdministrator(createRequest());
  assert.equal(creationJobs(h)[0][1].phase, "provisioned");
  assert.equal(creationJobs(h)[0][1].status, "pending");
  await h.deleteManagedUser(deleteRequest(first.uid, "owner"));
  const second = await h.createAdministrator(createRequest());
  assert.notEqual(second.uid, first.uid);
  assert.equal(h.accounts.get(second.uid).disabled, false);
});

test("an enabled creation with lost final status reconciles without replacing its password or downgrading its job", async () => {
  const h = harness();
  let failed = false;
  h.hooks.beforeCommit = (writes) => {
    if (
      !failed &&
      writes.some(
        (write) =>
          write.path.startsWith("administratorCreations/") &&
          write.data?.status === "completed",
      )
    ) {
      failed = true;
      throw new Error("lost final creation update");
    }
  };
  const first = await h.createAdministrator(createRequest());
  h.advance(180_001);
  await assert.rejects(
    h.createAdministrator(
      createRequest("admin", {
        ...input,
        password: "different-fixture-password",
      }),
    ),
    { code: "already-exists" },
  );
  assert.equal(h.credentials.get(first.uid), input.password);
  assert.equal(h.calls.create.length, 1);
  assert.equal(h.calls.delete.length, 0);
  assert.equal(creationJobs(h)[0][1].status, "completed");
});

test("deletion racing after provisioning prevents Auth enable and preserves its tombstone", async () => {
  const h = harness();
  let changed = false;
  h.hooks.afterCommit = (writes) => {
    const provision = writes.find(
      (write) => write.data?.phase === "provisioned",
    );
    if (!changed && provision) {
      changed = true;
      h.documents.set("managedUserDeletions/adm_operation1", {
        status: "pending",
      });
      h.documents.delete("admins/adm_operation1");
      Object.assign(h.documents.get("users/adm_operation1"), {
        enabled: false,
        deleting: true,
      });
    }
  };
  await assert.rejects(h.createAdministrator(createRequest()), {
    code: "failed-precondition",
  });
  assert.equal(h.calls.update.length, 0);
  assert.equal(h.accounts.get("adm_operation1").disabled, true);
  assert.equal(
    h.documents.get("managedUserDeletions/adm_operation1").status,
    "pending",
  );
});
