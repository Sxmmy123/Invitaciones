import { randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { DetectionError } from "./analyze.js";
import {
  assertCurrentOrder,
  assertUsableDesign,
  designVersion,
  generationKey,
  GENERATION_CACHE_MS,
  GENERATION_LEASE_MS,
  nextGenerationQuota,
} from "./generation.js";

const denied = () =>
  new DetectionError(
    "permission-denied",
    "Solo los administradores pueden generar alternativas.",
  );
const busy = () =>
  new DetectionError(
    "already-exists",
    "Estas alternativas ya se están generando. Espera y revisa el historial del pedido.",
  );

function resultFromRecord(record) {
  if (
    record?.status !== "completed" ||
    !Array.isArray(record.alternatives) ||
    record.alternatives.length !== 3
  )
    return null;
  const {
    generationId,
    designId,
    designName,
    clientRevision,
    confirmedQuantity,
    printWidthMm,
    printHeightMm,
    alternatives,
  } = record;
  return {
    generationId,
    designId,
    designName,
    clientRevision,
    confirmedQuantity,
    printWidthMm,
    printHeightMm,
    alternatives,
  };
}

/** Firestore adapter, with a transactional lock shared by every administrator. */
export function createGenerationStore({
  db,
  model,
  now = Date.now,
  makeId = randomUUID,
  fromMillis = Timestamp.fromMillis,
}) {
  async function readCurrent(transaction, reservation) {
    const { uid, input } = reservation;
    const [member, orderSnapshot, designSnapshot] = await Promise.all([
      transaction.get(db.doc(`admins/${uid}`)),
      transaction.get(db.doc(`orders/${input.orderId}`)),
      transaction.get(db.doc(`designs/${input.designId}`)),
    ]);
    if (!member.exists) throw denied();
    const order = orderSnapshot.exists ? orderSnapshot.data() : null;
    const design = designSnapshot.exists ? designSnapshot.data() : null;
    assertCurrentOrder(order, input);
    assertUsableDesign(design, input, reservation.version);
    return { order, design };
  }

  return {
    async reserve(uid, input) {
      // Keep the identifier stable across Firestore transaction retries.
      const generationId = makeId(),
        selectedModel = model();
      return db.runTransaction(async (transaction) => {
        const { order, design } = await readCurrent(transaction, {
          uid,
          input,
        });
        const lockKey = generationKey(input, design, selectedModel);
        const lockRef = db.doc(`generationLocks/${lockKey}`),
          quotaRef = db.doc(`imageGenerationUsage/${uid}`);
        const [lockSnapshot, quotaSnapshot] = await Promise.all([
          transaction.get(lockRef),
          transaction.get(quotaRef),
        ]);
        const lock = lockSnapshot.data() || {},
          time = now();
        if (lock.status === "pending" && lock.leaseUntil > time) throw busy();
        if (
          lock.status === "completed" &&
          time - lock.completedAt < GENERATION_CACHE_MS &&
          typeof lock.generationId === "string"
        ) {
          const record = await transaction.get(
            db.doc(`orderGenerations/${lock.generationId}`),
          );
          const cached = resultFromRecord(record.data());
          if (cached) return { cached };
        }
        const quota = nextGenerationQuota(quotaSnapshot.data() || {}, time);
        transaction.set(quotaRef, {
          ...quota,
          expireAt: fromMillis(time + 2 * 86_400_000),
        });
        transaction.set(lockRef, {
          generationId,
          status: "pending",
          leaseUntil: time + GENERATION_LEASE_MS,
        });
        transaction.set(db.doc(`orderGenerations/${generationId}`), {
          generationId,
          orderId: input.orderId,
          designId: input.designId,
          designName: design.name,
          clientRevision: input.expectedRevision,
          confirmedQuantity: input.expectedQuantity,
          printWidthMm: design.printWidthMm,
          printHeightMm: design.printHeightMm,
          createdBy: uid,
          createdAt: fromMillis(time),
          status: "pending",
          model: selectedModel,
        });
        return {
          uid,
          input,
          order,
          design,
          generationId,
          lockKey,
          version: designVersion(design),
          model: selectedModel,
        };
      });
    },

    async ensureCurrent(reservation) {
      return db.runTransaction(async (transaction) => {
        await readCurrent(transaction, reservation);
        const lock = (
          await transaction.get(
            db.doc(`generationLocks/${reservation.lockKey}`),
          )
        ).data();
        if (
          lock?.generationId !== reservation.generationId ||
          lock.status !== "pending" ||
          lock.leaseUntil <= now()
        )
          throw busy();
      });
    },

    async complete(reservation, result) {
      await db.runTransaction(async (transaction) => {
        await readCurrent(transaction, reservation);
        const lockRef = db.doc(`generationLocks/${reservation.lockKey}`);
        const lock = (await transaction.get(lockRef)).data();
        if (
          lock?.generationId !== reservation.generationId ||
          lock.status !== "pending" ||
          lock.leaseUntil <= now()
        )
          throw busy();
        const time = now();
        transaction.update(
          db.doc(`orderGenerations/${reservation.generationId}`),
          {
            ...result,
            status: "completed",
            completedAt: fromMillis(time),
          },
        );
        transaction.set(lockRef, {
          generationId: reservation.generationId,
          status: "completed",
          completedAt: time,
        });
      });
    },

    async fail(reservation, code) {
      await db.runTransaction(async (transaction) => {
        const lockRef = db.doc(`generationLocks/${reservation.lockKey}`);
        const lock = (await transaction.get(lockRef)).data();
        if (
          lock?.generationId !== reservation.generationId ||
          lock.status !== "pending"
        )
          return;
        transaction.update(
          db.doc(`orderGenerations/${reservation.generationId}`),
          {
            status: "failed",
            errorCode: code,
            failedAt: fromMillis(now()),
          },
        );
        transaction.set(lockRef, {
          generationId: reservation.generationId,
          status: "failed",
        });
      });
    },
  };
}
