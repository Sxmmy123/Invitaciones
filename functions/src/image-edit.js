import { createHash } from "node:crypto";
import { DetectionError, MAX_IMAGE_BYTES } from "./analyze.js";
import { inspectImage } from "./image.js";

const badOutput = () =>
  new DetectionError(
    "data-loss",
    "El servicio no devolvió tres imágenes PNG válidas. No se guardó un resultado parcial.",
  );
export const MAX_EDIT_RESPONSE_BYTES =
  3 * Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 1024 * 1024;

export function parseEditedImages(payload) {
  if (!payload || !Array.isArray(payload.data) || payload.data.length !== 3)
    throw badOutput();
  const hashes = new Set();
  return payload.data.map((item) => {
    const encoded = item?.b64_json;
    if (
      typeof encoded !== "string" ||
      !encoded.length ||
      encoded.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
      encoded.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
    )
      throw badOutput();
    try {
      const image = inspectImage(Buffer.from(encoded, "base64"), "image/png");
      if (image.width * image.height > 40_000_000) throw badOutput();
      const hash = createHash("sha256").update(image.bytes).digest("hex");
      if (hashes.has(hash)) throw badOutput();
      hashes.add(hash);
      return image;
    } catch {
      throw badOutput();
    }
  });
}

export async function editInvitationImages(
  image,
  prompt,
  { apiKey, model, fetchImpl = fetch },
) {
  if (!apiKey || typeof model !== "string" || !model.trim())
    throw new DetectionError(
      "failed-precondition",
      "La generación de imágenes todavía no está configurada.",
    );
  const form = new FormData();
  form.set("model", model);
  form.set("prompt", prompt);
  form.set("n", "3");
  form.set("output_format", "png");
  form.set("quality", "high");
  form.set("size", "auto");
  // GPT Image 2.6 preserves input fidelity by default; input_fidelity is unsupported.
  const extension = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
  }[image.mime];
  if (!extension)
    throw new DetectionError(
      "failed-precondition",
      "La imagen original no es compatible.",
    );
  form.append(
    "image[]",
    new Blob([image.bytes], { type: image.mime }),
    `original.${extension}`,
  );
  let response;
  try {
    response = await fetchImpl("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(360_000),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError")
      throw new DetectionError(
        "deadline-exceeded",
        "La generación tardó demasiado. Revisa el historial antes de volver a intentar.",
      );
    throw new DetectionError(
      "unavailable",
      "No pudimos conectar con el servicio de imágenes. Inténtalo de nuevo más tarde.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 429)
      throw new DetectionError(
        "resource-exhausted",
        "El servicio de imágenes alcanzó su límite. Espera antes de volver a intentar.",
      );
    if ([400, 401, 403, 404].includes(response.status))
      throw new DetectionError(
        "failed-precondition",
        "El servicio no pudo aceptar la generación. Revisa la imagen y la configuración del modelo.",
      );
    throw new DetectionError(
      "unavailable",
      "No pudimos generar las imágenes en este momento. Inténtalo de nuevo más tarde.",
    );
  }
  if (!response.body) throw badOutput();
  const reader = response.body.getReader(),
    chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_EDIT_RESPONSE_BYTES) throw badOutput();
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks, length).toString("utf8"));
  } catch {
    throw badOutput();
  }
  // Never return/log provider bodies, revised prompts or arbitrary image URLs.
  return parseEditedImages(payload);
}
