import { createHash, randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import {
  isOwnerIdentity,
  ManagedUserError,
  normalizeEmail,
  validateCreateAdministrator,
  validateDeleteManagedUser,
} from "./managed-user-validation.js";

const LEASE_MS = 180_000;
const denied = () =>
  new ManagedUserError(
    "permission-denied",
    "Solo los administradores actuales pueden gestionar usuarios.",
  );
const busy = () =>
  new ManagedUserError(
    "already-exists",
    "Esta operación ya está en curso. Espera antes de volver a intentar.",
  );
const existing = () =>
  new ManagedUserError(
    "already-exists",
    "Este correo ya tiene una cuenta. No se cambió su contraseña ni su acceso.",
  );
const incomplete = () =>
  new ManagedUserError(
    "unavailable",
    "No se pudo completar la creación. Vuelve a intentar con el mismo correo; no se modificó ninguna cuenta existente.",
  );
const unsafeRecovery = () =>
  new ManagedUserError(
    "failed-precondition",
    "La cuenta cambió durante la operación. Contacta al propietario para revisarla antes de volver a intentar.",
  );
const accountMissing = (error) => error?.code === "auth/user-not-found";
const cloneData = (snapshot) => (snapshot.exists ? snapshot.data() : null);
const timestampEqual = (a, b) =>
  a?.seconds === b?.seconds && a?.nanoseconds === b?.nanoseconds;

/** Auth operations intentionally live outside retriable Firestore callbacks. */
export function createManagedUserHandlers({
  db,
  authAdmin,
  now = Date.now,
  makeId = randomUUID,
  fromMillis = Timestamp.fromMillis,
}) {
  async function getUserOrNull(uid) {
    try {
      return await authAdmin.getUser(uid);
    } catch (error) {
      if (accountMissing(error)) return null;
      throw error;
    }
  }

  async function getActor(request) {
    const uid = request.auth?.uid;
    if (!uid)
      throw new ManagedUserError(
        "unauthenticated",
        "Ingresa como administrador para gestionar usuarios.",
      );
    const actorAuth = await getUserOrNull(uid);
    if (!actorAuth || actorAuth.disabled) throw denied();
    await db.runTransaction((transaction) =>
      readActor(transaction, uid, actorAuth),
    );
    return { uid, auth: actorAuth };
  }

  async function refreshActor(actor) {
    actor.auth = await getUserOrNull(actor.uid);
    if (!actor.auth || actor.auth.disabled) throw denied();
  }

  async function readActor(transaction, uid, actorAuth) {
    const [memberSnapshot, profileSnapshot, deletionSnapshot] =
      await Promise.all([
        transaction.get(db.doc(`admins/${uid}`)),
        transaction.get(db.doc(`users/${uid}`)),
        transaction.get(db.doc(`managedUserDeletions/${uid}`)),
      ]);
    const member = cloneData(memberSnapshot),
      profile = cloneData(profileSnapshot);
    if (
      !member ||
      !["owner", "admin"].includes(member.role) ||
      deletionSnapshot.exists ||
      profile?.deleting === true ||
      profile?.enabled === false ||
      !actorAuth ||
      actorAuth.disabled
    )
      throw denied();
    return {
      member,
      profile,
      owner: isOwnerIdentity(member, profile, actorAuth),
    };
  }

  function creationRef(email) {
    return db.doc(
      `administratorCreations/${createHash("sha256").update(email).digest("hex")}`,
    );
  }

  function ownedAuth(user, job) {
    const created = Date.parse(user?.metadata?.creationTime || "");
    return (
      user &&
      user.uid === job.uid &&
      normalizeEmail(user.email) === job.email &&
      user.displayName === job.name &&
      Number.isFinite(created) &&
      created >= Math.floor(job.startedAtMs / 1000) * 1000
    );
  }

  function ownedProfile(profile, job) {
    return (
      !profile ||
      (profile.name === job.name &&
        normalizeEmail(profile.email) === job.email &&
        profile.kind === "team" &&
        timestampEqual(profile.createdAt, job.provisionedAt))
    );
  }

  function ownedMembership(member, job) {
    return (
      !member ||
      (member.name === job.name &&
        normalizeEmail(member.email) === job.email &&
        member.role === "admin" &&
        member.createdBy === job.actorId &&
        timestampEqual(member.createdAt, job.provisionedAt))
    );
  }

  async function acquireCreation(actor, input) {
    const reference = creationRef(input.email),
      operationId = makeId();
    const uid = `adm_${operationId.replace(/-/gu, "")}`;
    if (uid === actor.uid || uid.length > 128) throw unsafeRecovery();
    const before = await db.runTransaction(async (transaction) => {
      await readActor(transaction, actor.uid, actor.auth);
      return cloneData(await transaction.get(reference));
    });
    // A deliberately deleted administrator may be created again with a fresh UID.
    const recreateUid =
      before && !(await getUserOrNull(before.uid)) ? before.uid : null;
    try {
      return await db.runTransaction(async (transaction) => {
        await readActor(transaction, actor.uid, actor.auth);
        const previous = cloneData(await transaction.get(reference)),
          time = now();
        if (previous && previous.status !== "failed") {
          const deletion =
            recreateUid === previous.uid
              ? cloneData(
                  await transaction.get(
                    db.doc(`managedUserDeletions/${previous.uid}`),
                  ),
                )
              : null;
          if (deletion?.status !== "completed") {
            if (previous.status === "completed") throw existing();
            if (previous.leaseUntil > time) throw busy();
            transaction.update(reference, {
              leaseUntil: time + LEASE_MS,
              leaseToken: operationId,
            });
            return {
              ...previous,
              reference,
              leaseToken: operationId,
              recover: true,
            };
          }
        }
        const job = {
          uid,
          name: input.name,
          email: input.email,
          actorId: actor.uid,
          operationId,
          status: "pending",
          phase: "reserved",
          startedAtMs: time,
          createdAt: fromMillis(time),
          leaseUntil: time + LEASE_MS,
          leaseToken: operationId,
        };
        transaction.set(reference, job);
        return { ...job, reference, recover: false };
      });
    } catch (error) {
      if (error instanceof ManagedUserError) throw error;
      // A reservation may have committed even if its acknowledgement was lost.
      return db.runTransaction(async (transaction) => {
        await readActor(transaction, actor.uid, actor.auth);
        const current = cloneData(await transaction.get(reference));
        if (
          current?.operationId !== operationId ||
          current.uid !== uid ||
          current.leaseToken !== operationId
        )
          throw error;
        return { ...current, reference, recover: false };
      });
    }
  }

  async function readCreation(transaction, job) {
    const current = cloneData(await transaction.get(job.reference));
    if (
      !current ||
      current.uid !== job.uid ||
      current.operationId !== job.operationId ||
      current.leaseToken !== job.leaseToken
    )
      throw busy();
    return current;
  }

  async function releaseCreation(job, status) {
    await db.runTransaction(async (transaction) => {
      await readCreation(transaction, job);
      transaction.update(job.reference, { status, leaseUntil: 0 });
    });
  }

  async function creationIsProvisioned(job, actor, renewLease = false) {
    return db.runTransaction(async (transaction) => {
      await readActor(transaction, actor.uid, actor.auth);
      const current = await readCreation(transaction, job);
      const [profileSnapshot, memberSnapshot, tombstone] = await Promise.all([
        transaction.get(db.doc(`users/${job.uid}`)),
        transaction.get(db.doc(`admins/${job.uid}`)),
        transaction.get(db.doc(`managedUserDeletions/${job.uid}`)),
      ]);
      const valid =
        current.phase === "provisioned" &&
        !tombstone.exists &&
        profileSnapshot.exists &&
        memberSnapshot.exists &&
        ownedProfile(profileSnapshot.data(), current) &&
        ownedMembership(memberSnapshot.data(), current);
      if (valid && renewLease)
        transaction.update(job.reference, { leaseUntil: now() + LEASE_MS });
      return valid;
    });
  }

  async function compensateCreation(job) {
    const target = await getUserOrNull(job.uid);
    // An enabled account could already be in use. Never roll it back automatically.
    if (
      target &&
      (!ownedAuth(target, job) ||
        target.disabled !== true ||
        isOwnerIdentity(target))
    )
      throw unsafeRecovery();
    await db.runTransaction(async (transaction) => {
      const current = await readCreation(transaction, job);
      const [profileSnapshot, memberSnapshot, tombstone] = await Promise.all([
        transaction.get(db.doc(`users/${job.uid}`)),
        transaction.get(db.doc(`admins/${job.uid}`)),
        transaction.get(db.doc(`managedUserDeletions/${job.uid}`)),
      ]);
      const profile = cloneData(profileSnapshot),
        member = cloneData(memberSnapshot);
      if (
        tombstone.exists ||
        isOwnerIdentity(profile, member) ||
        !ownedProfile(profile, current) ||
        !ownedMembership(member, current)
      )
        throw unsafeRecovery();
      if (memberSnapshot.exists) transaction.delete(memberSnapshot.ref);
      if (profileSnapshot.exists) transaction.delete(profileSnapshot.ref);
      transaction.update(job.reference, {
        status: "cleanupPending",
        phase: "rollback",
        leaseUntil: now() + LEASE_MS,
      });
    });
    // Re-read identity immediately before deleting only our newly reserved UID.
    const checked = await getUserOrNull(job.uid);
    if (
      checked &&
      (!ownedAuth(checked, job) ||
        checked.disabled !== true ||
        isOwnerIdentity(checked))
    )
      throw unsafeRecovery();
    if (checked) {
      try {
        await authAdmin.deleteUser(job.uid);
      } catch (error) {
        if (!accountMissing(error) && (await getUserOrNull(job.uid)))
          throw error;
      }
    }
    await releaseCreation(job, "failed");
  }

  async function recoverCreation(job, actor) {
    const target = await getUserOrNull(job.uid);
    if (target && !ownedAuth(target, job)) throw unsafeRecovery();
    if (target && target.disabled !== true) {
      if (await creationIsProvisioned(job, actor)) {
        await releaseCreation(job, "completed").catch(() => {});
        throw existing();
      }
      throw unsafeRecovery();
    }
    await compensateCreation(job);
  }

  async function provisionCreation(job, actor) {
    await refreshActor(actor);
    const time = fromMillis(now());
    await db.runTransaction(async (transaction) => {
      await readActor(transaction, actor.uid, actor.auth);
      await readCreation(transaction, job);
      const [profile, member, tombstone] = await Promise.all([
        transaction.get(db.doc(`users/${job.uid}`)),
        transaction.get(db.doc(`admins/${job.uid}`)),
        transaction.get(db.doc(`managedUserDeletions/${job.uid}`)),
      ]);
      if (profile.exists || member.exists || tombstone.exists)
        throw unsafeRecovery();
      transaction.set(db.doc(`users/${job.uid}`), {
        name: job.name,
        email: job.email,
        kind: "team",
        enabled: true,
        createdAt: time,
      });
      transaction.set(db.doc(`admins/${job.uid}`), {
        name: job.name,
        email: job.email,
        role: "admin",
        createdBy: actor.uid,
        createdAt: time,
      });
      transaction.update(job.reference, {
        phase: "provisioned",
        provisionedAt: time,
      });
    });
  }

  async function createAdministrator(request) {
    const actor = await getActor(request),
      input = validateCreateAdministrator(request.data);
    let job = await acquireCreation(actor, input);
    if (job.recover) {
      try {
        await recoverCreation(job, actor);
      } catch (error) {
        if (!(
          error instanceof ManagedUserError && error.code === "already-exists"
        ))
          await releaseCreation(job, "cleanupPending").catch(() => {});
        throw error instanceof ManagedUserError ? error : incomplete();
      }
      job = await acquireCreation(actor, input);
      if (job.recover) throw busy();
    }
    let created = false,
      provisioned = false;
    try {
      try {
        await authAdmin.createUser({
          uid: job.uid,
          email: input.email,
          displayName: input.name,
          password: input.password,
          disabled: true,
        });
        created = true;
      } catch (error) {
        // SDK/network retries may report a collision after creating our UID.
        // Only this random reserved identity is inspected; an existing email's
        // unrelated UID is never adopted, modified or compensated.
        const target = await getUserOrNull(job.uid);
        if (ownedAuth(target, job) && target.disabled === true) {
          created = true;
        } else if (
          ["auth/email-already-exists", "auth/uid-already-exists"].includes(
            error?.code,
          )
        ) {
          await releaseCreation(job, "failed").catch(() => {});
          throw existing();
        } else {
          throw error;
        }
      }
      try {
        await provisionCreation(job, actor);
        provisioned = true;
      } catch (error) {
        // Never compensate a write that actually committed with a lost response.
        if (await creationIsProvisioned(job, actor)) provisioned = true;
        else throw error;
      }
      await refreshActor(actor);
      if (!(await creationIsProvisioned(job, actor, true)))
        throw unsafeRecovery();
      try {
        await authAdmin.updateUser(job.uid, { disabled: false });
      } catch (error) {
        const target = await getUserOrNull(job.uid);
        if (!ownedAuth(target, job) || target.disabled !== false) throw error;
      }
      // No post-read can turn an acknowledged complete creation into a false failure.
      await releaseCreation(job, "completed").catch(() => {});
      return { uid: job.uid, name: job.name, email: job.email };
    } catch (error) {
      if (
        error instanceof ManagedUserError &&
        error.code === "already-exists" &&
        !created
      )
        throw error;
      if (created || provisioned) {
        try {
          await compensateCreation(job);
        } catch {
          await releaseCreation(job, "cleanupPending").catch(() => {});
        }
      } else {
        // Creation may have succeeded despite a network failure. Keep the UID for recovery.
        await releaseCreation(job, "cleanupPending").catch(() => {});
      }
      throw error instanceof ManagedUserError ? error : incomplete();
    }
  }

  function assertDeleteTarget(
    actor,
    actorState,
    uid,
    member,
    profile,
    targetAuth,
    job,
  ) {
    if (uid === actor.uid)
      throw new ManagedUserError(
        "failed-precondition",
        "No puedes eliminar tu propia cuenta.",
      );
    if (isOwnerIdentity(member, profile, targetAuth))
      throw new ManagedUserError(
        "failed-precondition",
        "La cuenta del propietario está protegida y no puede eliminarse.",
      );
    if ((member || job?.targetWasAdmin) && !actorState.owner)
      throw new ManagedUserError(
        "permission-denied",
        "Solo el propietario puede eliminar otra cuenta administradora.",
      );
    if (
      job &&
      targetAuth &&
      targetAuth.metadata?.creationTime !== job.targetAuthCreationTime
    )
      throw unsafeRecovery();
  }

  async function acquireDeletion(actor, uid, targetAuth) {
    const reference = db.doc(`managedUserDeletions/${uid}`),
      token = makeId();
    try {
      return await db.runTransaction(async (transaction) => {
        const actorState = await readActor(transaction, actor.uid, actor.auth);
        const [memberSnapshot, profileSnapshot, jobSnapshot] =
          await Promise.all([
            transaction.get(db.doc(`admins/${uid}`)),
            transaction.get(db.doc(`users/${uid}`)),
            transaction.get(reference),
          ]);
        const member = cloneData(memberSnapshot),
          profile = cloneData(profileSnapshot),
          previous = cloneData(jobSnapshot);
        assertDeleteTarget(
          actor,
          actorState,
          uid,
          member,
          profile,
          targetAuth,
          previous,
        );
        if (previous?.status === "completed") return { uid, completed: true };
        if (!previous && !member && !profile && !targetAuth)
          throw new ManagedUserError(
            "not-found",
            "No encontramos este usuario.",
          );
        if (previous?.leaseUntil > now()) throw busy();
        const time = now(),
          job = {
            ...(previous || {}),
            uid,
            status: "pending",
            phase: previous?.phase || "access-revoked",
            actorId: previous?.actorId || actor.uid,
            targetWasAdmin: !!(member || previous?.targetWasAdmin),
            targetAuthCreationTime: previous
              ? previous.targetAuthCreationTime
              : targetAuth?.metadata?.creationTime || null,
            createdAt: previous?.createdAt || fromMillis(time),
            updatedAt: fromMillis(time),
            leaseToken: token,
            leaseUntil: time + LEASE_MS,
          };
        transaction.set(reference, job);
        if (memberSnapshot.exists) transaction.delete(memberSnapshot.ref);
        if (profileSnapshot.exists)
          transaction.update(profileSnapshot.ref, {
            enabled: false,
            deleting: true,
          });
        return { ...job, reference, completed: false };
      });
    } catch (error) {
      if (error instanceof ManagedUserError) throw error;
      return db.runTransaction(async (transaction) => {
        const actorState = await readActor(transaction, actor.uid, actor.auth);
        const [savedSnapshot, memberSnapshot, profileSnapshot] =
          await Promise.all([
            transaction.get(reference),
            transaction.get(db.doc(`admins/${uid}`)),
            transaction.get(db.doc(`users/${uid}`)),
          ]);
        const saved = cloneData(savedSnapshot);
        if (saved?.leaseToken !== token || saved.status !== "pending")
          throw error;
        assertDeleteTarget(
          actor,
          actorState,
          uid,
          cloneData(memberSnapshot),
          cloneData(profileSnapshot),
          targetAuth,
          saved,
        );
        return { ...saved, reference, completed: false };
      });
    }
  }

  async function readDeletion(transaction, actor, job, targetAuth) {
    const actorState = await readActor(transaction, actor.uid, actor.auth);
    const [jobSnapshot, memberSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(job.reference),
      transaction.get(db.doc(`admins/${job.uid}`)),
      transaction.get(db.doc(`users/${job.uid}`)),
    ]);
    const current = cloneData(jobSnapshot),
      member = cloneData(memberSnapshot),
      profile = cloneData(profileSnapshot);
    if (
      !current ||
      current.leaseToken !== job.leaseToken ||
      current.status !== "pending"
    )
      throw busy();
    assertDeleteTarget(
      actor,
      actorState,
      job.uid,
      member,
      profile,
      targetAuth,
      current,
    );
    return { current, memberSnapshot, profileSnapshot };
  }

  async function deleteManagedUser(request) {
    const actor = await getActor(request),
      uid = validateDeleteManagedUser(request.data);
    if (uid === actor.uid)
      throw new ManagedUserError(
        "failed-precondition",
        "No puedes eliminar tu propia cuenta.",
      );
    let job;
    try {
      job = await acquireDeletion(actor, uid, await getUserOrNull(uid));
      if (job.completed) return { uid, deleted: true };
      const checkedAuth = await getUserOrNull(uid);
      await refreshActor(actor);
      await db.runTransaction(async (transaction) => {
        const { current, memberSnapshot, profileSnapshot } = await readDeletion(
          transaction,
          actor,
          job,
          checkedAuth,
        );
        if (memberSnapshot.exists) transaction.delete(memberSnapshot.ref);
        if (profileSnapshot.exists)
          transaction.update(profileSnapshot.ref, {
            enabled: false,
            deleting: true,
          });
        transaction.update(job.reference, {
          targetWasAdmin: current.targetWasAdmin || memberSnapshot.exists,
          leaseUntil: now() + LEASE_MS,
        });
      });
      if (checkedAuth) {
        try {
          await authAdmin.deleteUser(uid);
        } catch (error) {
          if (!accountMissing(error) && (await getUserOrNull(uid))) throw error;
        }
      }
      // Only this user's receipt subcollection is ever traversed, never related orders.
      for (let page = 0; page < 50; page++) {
        await refreshActor(actor);
        const remainingAuth = await getUserOrNull(uid);
        if (remainingAuth) throw unsafeRecovery();
        const completed = await db.runTransaction(async (transaction) => {
          const { memberSnapshot, profileSnapshot } = await readDeletion(
            transaction,
            actor,
            job,
            null,
          );
          const receipts = await transaction.get(
            db.collection(`admins/${uid}/editReceipts`).limit(200),
          );
          if (receipts.docs.length) {
            for (const receipt of receipts.docs)
              transaction.delete(receipt.ref);
            transaction.update(job.reference, {
              phase: "auth-deleted",
              leaseUntil: now() + LEASE_MS,
            });
            return false;
          }
          if (profileSnapshot.exists) transaction.delete(profileSnapshot.ref);
          if (memberSnapshot.exists) transaction.delete(memberSnapshot.ref);
          transaction.update(job.reference, {
            status: "completed",
            phase: "completed",
            completedAt: fromMillis(now()),
            leaseUntil: 0,
          });
          return true;
        });
        if (completed) return { uid, deleted: true };
      }
      throw new ManagedUserError(
        "resource-exhausted",
        "Falta terminar de limpiar los avisos del usuario. Vuelve a pulsar eliminar para continuar.",
      );
    } catch (error) {
      if (job?.reference) {
        // Reconcile an uncertain final commit without repeating Auth deletion.
        const completed = await db
          .runTransaction(async (transaction) => {
            await readActor(transaction, actor.uid, actor.auth);
            const current = cloneData(await transaction.get(job.reference));
            return (
              current?.leaseToken === job.leaseToken &&
              current.status === "completed"
            );
          })
          .catch(() => false);
        if (completed) return { uid, deleted: true };
        await db
          .runTransaction(async (transaction) => {
            const current = cloneData(await transaction.get(job.reference));
            if (
              current?.leaseToken === job.leaseToken &&
              current.status === "pending"
            )
              transaction.update(job.reference, { leaseUntil: 0 });
          })
          .catch(() => {});
      }
      if (error instanceof ManagedUserError) throw error;
      throw new ManagedUserError(
        "unavailable",
        "La eliminación quedó pendiente. Vuelve a pulsar eliminar para terminarla; los pedidos y sus importes se conservan.",
      );
    }
  }

  return { createAdministrator, deleteManagedUser };
}
