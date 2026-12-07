import { getApps, initializeApp } from "firebase-admin/app";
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

const app = getApps()[0] || initializeApp();
const db = getFirestore(app);
const apiKey = defineSecret("OPENAI_API_KEY");
const model = defineString("OPENAI_VISION_MODEL", { default: "gpt-6.1-sol" });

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
