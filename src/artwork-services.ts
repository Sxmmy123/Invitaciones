import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { getStorage, ref, uploadBytes } from "firebase/storage";
import { app, auth, db } from "./firebase";
import type { DesignTemplate } from "./design-model";
import type { Order } from "./model";

export interface OrderArtwork {
  orderId: string;
  path: string;
  designId: string;
  designName: string;
  clientRevision: number;
  confirmedQuantity: number;
  printWidthMm: number;
  printHeightMm: number;
  createdBy: string;
  createdAt?: { seconds: number; nanoseconds?: number } | null;
}

const storage = getStorage(app);
storage.maxOperationRetryTime = 45_000;
storage.maxUploadRetryTime = 90_000;

export function watchOrderArtwork(
  orderId: string,
  next: (artwork: OrderArtwork | null) => void,
  error: (error: Error) => void,
) {
  return onSnapshot(
    doc(db, "orderArtwork", orderId),
    (snapshot) => {
      next(snapshot.exists() ? (snapshot.data() as OrderArtwork) : null);
    },
    error,
  );
}

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (!canvas.width || !canvas.height) {
      reject(new Error("Genera la imagen antes de guardarla."));
      return;
    }
    try {
      canvas.toBlob((blob) => {
        if (!blob || !blob.size || blob.type !== "image/png") {
          reject(
            new Error("No se pudo preparar la imagen PNG. Vuelve a generarla."),
          );
        } else if (blob.size > 20 * 1024 * 1024) {
          reject(
            new Error(
              "La imagen supera los 20 MB. Reduce las dimensiones del diseño antes de guardarla.",
            ),
          );
        } else resolve(blob);
      }, "image/png");
    } catch {
      reject(
        new Error(
          "No se pudo preparar la imagen. Vuelve a cargar los archivos del diseño y genera otra vez.",
        ),
      );
    }
  });
}

export async function saveOrderArtwork(
  order: Order,
  design: DesignTemplate,
  canvas: HTMLCanvasElement,
): Promise<OrderArtwork> {
  const user = auth.currentUser;
  if (!user)
    throw new Error("Ingresa como administrador para guardar la imagen final.");
  const clientRevision = order.clientRevision ?? 0;
  const confirmedQuantity = order.confirmedQuantity ?? order.requestedQuantity;
  if (
    !Number.isInteger(clientRevision) ||
    clientRevision < 0 ||
    !Number.isInteger(confirmedQuantity) ||
    confirmedQuantity < 1 ||
    confirmedQuantity > 10000 ||
    !Number.isFinite(design.printWidthMm) ||
    design.printWidthMm <= 0 ||
    design.printWidthMm > 2000 ||
    !Number.isFinite(design.printHeightMm) ||
    design.printHeightMm <= 0 ||
    design.printHeightMm > 2000
  )
    throw new Error(
      "Revisa la cantidad y las dimensiones de impresión antes de guardar.",
    );
  const blob = await pngBlob(canvas);
  const path = `orders/${order.id}/artwork/${crypto.randomUUID()}.png`;
  await uploadBytes(ref(storage, path), blob, { contentType: "image/png" });
  const artworkRef = doc(db, "orderArtwork", order.id);
  const artwork: OrderArtwork = {
    orderId: order.id,
    path,
    designId: design.id,
    designName: design.name,
    clientRevision,
    confirmedQuantity,
    printWidthMm: design.printWidthMm,
    printHeightMm: design.printHeightMm,
    createdBy: user.uid,
    createdAt: null,
  };
  await runTransaction(db, async (transaction) => {
    const currentOrder = await transaction.get(doc(db, "orders", order.id));
    const designRef = doc(db, "designs", design.id);
    const currentDesign = await transaction.get(designRef);
    const usageRef = doc(db, "designUsage", design.id, "orders", order.id);
    const previousUsage = await transaction.get(usageRef);
    if (!currentOrder.exists())
      throw new Error("El pedido ya no existe. Vuelve a la lista de pedidos.");
    if (!currentDesign.exists())
      throw new Error(
        "El diseño ya no existe. Selecciona otro diseño y genera la imagen.",
      );
    if (currentDesign.data().deleting === true)
      throw new Error(
        "Este diseño se está eliminando. Selecciona otro diseño para generar la imagen final.",
      );
    const current = currentOrder.data();
    if (
      (current.clientRevision ?? 0) !== clientRevision ||
      (current.confirmedQuantity ?? current.requestedQuantity) !==
        confirmedQuantity
    )
      throw new Error(
        "Los datos o la cantidad del pedido cambiaron. Recarga el pedido y vuelve a generar la imagen final.",
      );
    transaction.set(artworkRef, {
      ...artwork,
      createdAt: serverTimestamp(),
    });
    transaction.set(usageRef, {
      orderId: order.id,
      customerName: current.customerName,
      code: current.code,
      usedAt: serverTimestamp(),
    });
    const useCount = currentDesign.data().useCount ?? 0;
    if (!Number.isInteger(useCount) || useCount < 0)
      throw new Error(
        "No se pudo comprobar el historial del diseño. Recarga la galería antes de volver a guardar.",
      );
    transaction.update(designRef, {
      ...(previousUsage.exists() ? {} : { useCount: useCount + 1 }),
      lastUsedAt: serverTimestamp(),
    });
  });
  // The transaction acknowledgement confirms all three writes. A separate read
  // must not turn that committed save into an error; the watcher supplies its
  // canonical server timestamp without making the caller repeat the upload.
  return artwork;
}
