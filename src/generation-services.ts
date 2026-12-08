import { collection, onSnapshot, query, where } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, db } from "./firebase";
import type { Order } from "./model";
import type { DesignTemplate } from "./design-model";
import { loadDesignAsset } from "./design-services";
import { saveOrderArtwork, type OrderArtwork } from "./artwork-services";
import { missingInvitationFields } from "../functions/src/invitation-data.js";

export interface GenerationAlternative {
  id: string;
  path: string;
  width: number;
  height: number;
}
export interface GenerationResult {
  generationId: string;
  orderId?: string;
  designId: string;
  designName: string;
  clientRevision: number;
  confirmedQuantity: number;
  printWidthMm: number;
  printHeightMm: number;
  alternatives: GenerationAlternative[];
  createdAt?: { seconds: number; nanoseconds?: number } | null;
}
const functions = getFunctions(app, "southamerica-east1");
function complete(order: Order) {
  const missing = missingInvitationFields(order.details);
  if (missing.length)
    throw new Error(
      "Completa los datos del formulario: " +
        missing.map((item) => item.label).join(", ") +
        ".",
    );
}
function assertResult(
  orderId: string,
  result: GenerationResult,
): GenerationResult {
  const safe = /^[A-Za-z0-9_-]{1,128}$/;
  if (
    !result ||
    !safe.test(result.generationId) ||
    !safe.test(result.designId) ||
    !Array.isArray(result.alternatives) ||
    result.alternatives.length !== 3 ||
    !Number.isInteger(result.clientRevision) ||
    result.clientRevision < 0 ||
    !Number.isInteger(result.confirmedQuantity) ||
    result.confirmedQuantity < 1 ||
    result.confirmedQuantity > 10000 ||
    !result.designName ||
    !(result.printWidthMm > 0 && result.printWidthMm <= 2000) ||
    !(result.printHeightMm > 0 && result.printHeightMm <= 2000)
  )
    throw new Error(
      "La generación no devolvió tres alternativas válidas. Vuelve a intentar.",
    );
  const prefix = `orders/${orderId}/alternatives/${result.generationId}/`;
  if (
    result.alternatives.some(
      (item) =>
        !safe.test(item.id) ||
        item.path !== `${prefix}${item.id}.png` ||
        !Number.isInteger(item.width) ||
        !Number.isInteger(item.height) ||
        item.width < 1 ||
        item.height < 1 ||
        item.width > 20000 ||
        item.height > 20000 ||
        item.width * item.height > 40_000_000,
    ) ||
    new Set(result.alternatives.map((item) => item.id)).size !== 3
  )
    throw new Error("Las imágenes generadas no son válidas para este pedido.");
  return result;
}
export async function generateInvitationAlternatives(
  order: Order,
  design: DesignTemplate,
  adjustments = "",
): Promise<GenerationResult> {
  complete(order);
  const response = await httpsCallable<
    {
      orderId: string;
      designId: string;
      expectedRevision: number;
      expectedQuantity: number;
      adjustments: string;
    },
    GenerationResult
  >(functions, "generateInvitationAlternatives", { timeout: 540_000 })({
    orderId: order.id,
    designId: design.id,
    expectedRevision: order.clientRevision ?? 0,
    expectedQuantity: order.confirmedQuantity ?? order.requestedQuantity,
    adjustments: adjustments.trim(),
  });
  return assertResult(order.id, response.data);
}
export function watchOrderGenerations(
  orderId: string,
  next: (results: GenerationResult[]) => void,
  error: (error: Error) => void,
) {
  if (!orderId || orderId.includes("/")) return () => {};
  return onSnapshot(
    query(collection(db, "orderGenerations"), where("orderId", "==", orderId)),
    (snapshot) => {
      try {
        const results = snapshot.docs
          .filter(
            (entry) =>
              entry.data().status === undefined ||
              entry.data().status === "completed",
          )
          .map((entry) =>
            assertResult(orderId, {
              ...entry.data(),
              generationId: entry.id,
            } as GenerationResult),
          );
        results.sort(
          (a, b) =>
            (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0) ||
            (b.createdAt?.nanoseconds ?? 0) - (a.createdAt?.nanoseconds ?? 0),
        );
        next(results);
      } catch (failure) {
        error(
          failure instanceof Error
            ? failure
            : new Error("No se pudo abrir el historial de imágenes."),
        );
      }
    },
    error,
  );
}
export async function saveGeneratedAlternative(
  order: Order,
  result: GenerationResult,
  alternative: GenerationAlternative,
): Promise<OrderArtwork> {
  complete(order);
  assertResult(order.id, result);
  if (
    result.clientRevision !== (order.clientRevision ?? 0) ||
    result.confirmedQuantity !==
      (order.confirmedQuantity ?? order.requestedQuantity)
  )
    throw new Error(
      "El pedido cambió. Reemplaza los datos otra vez antes de guardar la imagen final.",
    );
  const selected = result.alternatives.find(
    (item) => item.id === alternative.id && item.path === alternative.path,
  );
  if (!selected)
    throw new Error("Elige una de las alternativas de este pedido.");
  const bitmap = await createImageBitmap(await loadDesignAsset(selected.path));
  const canvas = document.createElement("canvas");
  try {
    if (bitmap.width !== selected.width || bitmap.height !== selected.height)
      throw new Error("La imagen no coincide con la alternativa guardada.");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo preparar la imagen final.");
    context.drawImage(bitmap, 0, 0);
    const design: DesignTemplate = {
      id: result.designId,
      name: result.designName,
      width: selected.width,
      height: selected.height,
      printWidthMm: result.printWidthMm,
      printHeightMm: result.printHeightMm,
      originalPath: "",
      backgroundPath: "",
      fontAssets: [],
      regions: [],
      createdBy: "",
    };
    return await saveOrderArtwork(order, design, canvas);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
