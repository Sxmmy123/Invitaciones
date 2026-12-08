import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { defineSecret, defineString } from "firebase-functions/params";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  createAnalyzeDesign,
  DetectionError,
  MAX_IMAGE_BYTES,
  nextQuota,
} from "./analyze.js";
import { inspectImage, readBounded } from "./image.js";
import { detectImage } from "./openai.js";
import { createGenerateInvitationAlternatives } from "./generation.js";
import { createGenerationStore } from "./generation-store.js";
import { editInvitationImages } from "./image-edit.js";
import { createManagedUserHandlers } from "./managed-users.js";
import { ManagedUserError } from "./managed-user-validation.js";

const app = getApps()[0] || initializeApp();
const db = getFirestore(app);
const apiKey = defineSecret("OPENAI_API_KEY");
const model = defineString("OPENAI_VISION_MODEL", { default: "gpt-6.1-sol" });
const imageModel = defineString("OPENAI_IMAGE_MODEL", {
  default: "gpt-image-2.6-sunburst",
});

const managedUsers = createManagedUserHandlers({ db, authAdmin: getAuth(app) });
const managementOptions = {
  region: "southamerica-east1",
  timeoutSeconds: 120,
  memory: "256MiB",
  minInstances: 0,
  maxInstances: 2,
  concurrency: 4,
  cors: [
    "https://sxmmy123.github.io",
    "https://invitacion-data.web.app",
    "https://invitacion-data.firebaseapp.com",
    /^http:\/\/localhost(?::\d+)?$/,
  ],
};

function managementCallable(handler) {
  return async (request) => {
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof ManagedUserError)
        throw new HttpsError(error.code, error.message);
      // Auth responses and transient passwords never enter public errors or logs.
      throw new HttpsError(
        "unavailable",
        "No se pudo completar la gestión del usuario. Revisa la lista y vuelve a intentar.",
      );
    }
  };
}

export const createAdministrator = onCall(
  managementOptions,
  managementCallable(managedUsers.createAdministrator),
);
export const deleteManagedUser = onCall(
  managementOptions,
  managementCallable(managedUsers.deleteManagedUser),
);

async function downloadOriginal(path) {
  const bucket = getStorage(app).bucket();
  const [metadata] = await bucket.file(path).getMetadata();
  const size = Number(metadata.size);
  if (
    !Number.isFinite(size) ||
    size <= 0 ||
    size > MAX_IMAGE_BYTES ||
    !["image/png", "image/jpeg", "image/webp"].includes(metadata.contentType)
  )
    throw new DetectionError(
      "failed-precondition",
      "Usa una imagen PNG, JPEG o WebP de hasta 20 MB.",
    );
  const stream = bucket
    .file(path, { generation: metadata.generation })
    .createReadStream();
  const timer = setTimeout(
    () =>
      stream.destroy(
        new DetectionError(
          "deadline-exceeded",
          "La descarga tardó demasiado. Inténtalo de nuevo.",
        ),
      ),
    25_000,
  );
  timer.unref();
  try {
    return inspectImage(await readBounded(stream), metadata.contentType);
  } finally {
    clearTimeout(timer);
  }
}

const generateAlternatives = createGenerateInvitationAlternatives({
  ...createGenerationStore({ db, model: () => imageModel.value() }),
  downloadImage: downloadOriginal,
  async edit(image, prompt) {
    return editInvitationImages(image, prompt, {
      apiKey: apiKey.value(),
      model: imageModel.value(),
    });
  },
  async saveImage(path, image) {
    await getStorage(app)
      .bucket()
      .file(path)
      .save(image.bytes, {
        resumable: false,
        validation: "crc32c",
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: {
          contentType: "image/png",
          cacheControl: "private, max-age=3600",
        },
      });
  },
});

export const generateInvitationAlternatives = onCall(
  {
    region: "southamerica-east1",
    secrets: [apiKey],
    timeoutSeconds: 540,
    memory: "1GiB",
    minInstances: 0,
    maxInstances: 2,
    concurrency: 1,
    cors: [
      "https://sxmmy123.github.io",
      "https://invitacion-data.web.app",
      "https://invitacion-data.firebaseapp.com",
      /^http:\/\/localhost(?::\d+)?$/,
    ],
  },
  async (request) => {
    try {
      return await generateAlternatives(request);
    } catch (error) {
      if (error instanceof DetectionError)
        throw new HttpsError(error.code, error.message);
      if (error?.name === "TimeoutError" || error?.name === "AbortError")
        throw new HttpsError(
          "deadline-exceeded",
          "La generación tardó demasiado. Revisa el historial antes de volver a intentar.",
        );
      throw new HttpsError(
        "internal",
        "No pudimos guardar las tres alternativas. Revisa el historial y vuelve a intentar más tarde.",
      );
    }
  },
);

const analyze = createAnalyzeDesign({
  async authorizeAndConsume(uid) {
    await db.runTransaction(async (transaction) => {
      const member = await transaction.get(db.doc(`admins/${uid}`));
      if (!member.exists)
        throw new DetectionError(
          "permission-denied",
          "Solo los administradores pueden analizar diseños.",
        );
      const ref = db.doc(`visionUsage/${uid}`);
      const usage = await transaction.get(ref);
      const now = Date.now();
      transaction.set(ref, {
        ...nextQuota(usage.data(), now),
        expireAt: Timestamp.fromMillis(now + 2 * 86_400_000),
      });
    });
  },
  async getDesign(id) {
    const snapshot = await db.doc(`designs/${id}`).get();
    return snapshot.exists ? snapshot.data() : null;
  },
  async downloadImage(path) {
    // Only the application's configured bucket is used; callers supply no URL/bucket.
    const bucket = getStorage(app).bucket();
    const [metadata] = await bucket.file(path).getMetadata();
    const size = Number(metadata.size);
    if (
      !Number.isFinite(size) ||
      size <= 0 ||
      size > MAX_IMAGE_BYTES ||
      !["image/png", "image/jpeg", "image/webp"].includes(metadata.contentType)
    )
      throw new DetectionError(
        "failed-precondition",
        "Usa una imagen PNG, JPEG o WebP de hasta 20 MB.",
      );
    // Pin this object generation so a replacement cannot bypass metadata validation.
    const stream = bucket
      .file(path, { generation: metadata.generation })
      .createReadStream();
    const timer = setTimeout(
      () =>
        stream.destroy(
          new DetectionError(
            "deadline-exceeded",
            "La descarga tardó demasiado. Inténtalo de nuevo.",
          ),
        ),
      25_000,
    );
    timer.unref();
    try {
      return inspectImage(await readBounded(stream), metadata.contentType);
    } finally {
      clearTimeout(timer);
    }
  },
  async detect(image) {
    return detectImage(image, { apiKey: apiKey.value(), model: model.value() });
  },
});

export const analyzeDesign = onCall(
  {
    region: "southamerica-east1",
    secrets: [apiKey],
    timeoutSeconds: 180,
    memory: "512MiB",
    minInstances: 0,
    maxInstances: 2,
    concurrency: 2,
    cors: [
      "https://sxmmy123.github.io",
      "https://invitacion-data.web.app",
      "https://invitacion-data.firebaseapp.com",
      /^http:\/\/localhost(?::\d+)?$/,
    ],
  },
  async (request) => {
    try {
      return await analyze(request);
    } catch (error) {
      if (error instanceof DetectionError)
        throw new HttpsError(error.code, error.message);
      if (error?.name === "TimeoutError" || error?.name === "AbortError")
        throw new HttpsError(
          "deadline-exceeded",
          "El análisis tardó demasiado. Inténtalo de nuevo.",
        );
      throw new HttpsError(
        "internal",
        "No pudimos analizar el diseño. Inténtalo de nuevo más tarde.",
      );
    }
  },
);
