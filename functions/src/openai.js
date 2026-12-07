import { buildResponseBody, DetectionError, parseResponse } from "./analyze.js";

export async function detectImage(image, { apiKey, model, fetchImpl = fetch }) {
  if (!apiKey)
    throw new DetectionError(
      "failed-precondition",
      "El análisis todavía no está configurado.",
    );
  const response = await fetchImpl("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildResponseBody(image, model)),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new DetectionError(
      response.status === 429 ? "resource-exhausted" : "unavailable",
      "No pudimos analizar el diseño en este momento. Inténtalo de nuevo más tarde.",
    );
  }
  if (!response.body)
    throw new DetectionError(
      "unavailable",
      "El servicio de análisis no respondió.",
    );
  // Never pass provider responses/errors through to the client or logs.
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 1024 * 1024)
        throw new DetectionError(
          "data-loss",
          "La respuesta del análisis es demasiado grande.",
        );
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new DetectionError(
      "data-loss",
      "El análisis no devolvió una respuesta válida.",
    );
  }
  return parseResponse(payload, image);
}
