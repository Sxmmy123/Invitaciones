import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  deleteObject,
  getStorage,
  getBlob,
  listAll,
  ref,
  uploadBytes,
  type StorageReference,
} from "firebase/storage";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, auth, db } from "./firebase";
import {
  designSchema,
  textRegionSchema,
  type DesignTemplate,
  type DesignUsage,
  type TextRegion,
} from "./design-model";
import { z } from "zod";

const storage = getStorage(app);
storage.maxOperationRetryTime = 45_000;
storage.maxUploadRetryTime = 90_000;
const functions = getFunctions(app, "southamerica-east1");
function validateDesignId(id: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))
    throw new Error("Selecciona un diseño válido.");
}
export function watchDesigns(
  next: (designs: DesignTemplate[]) => void,
  error: (e: Error) => void,
) {
  return onSnapshot(
    collection(db, "designs"),
    (snapshot) =>
      next(
        snapshot.docs
          .map((d) => ({ ...d.data(), id: d.id }) as DesignTemplate)
          .sort((a, b) => a.name.localeCompare(b.name)),
      ),
    error,
  );
}
export async function uploadDesignAsset(
  id: string,
  file: File,
  kind: "images" | "fonts",
  fileName?: string,
) {
  validateDesignId(id);
  if (!["images", "fonts"].includes(kind))
    throw new Error("Selecciona un diseño válido para subir el archivo.");
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const types: Record<string, string> =
    kind === "images"
      ? {
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          webp: "image/webp",
        }
      : {
          woff: "font/woff",
          woff2: "font/woff2",
          ttf: "font/ttf",
          otf: "font/otf",
        };
  if (
    !types[ext] ||
    file.size > (kind === "images" ? 20 : 5) * 1024 * 1024 ||
    file.size === 0
  )
    throw new Error(
      kind === "images"
        ? "Usa PNG, JPG o WebP de hasta 20 MB."
        : "Usa una fuente TTF, OTF, WOFF o WOFF2 de hasta 5 MB.",
    );
  if (
    fileName !== undefined &&
    (typeof fileName !== "string" ||
      !new RegExp(`^[A-Za-z0-9_-]+\\.${ext}$`).test(fileName))
  )
    throw new Error("El nombre del archivo no es válido para este diseño.");
  const path = `designs/${id}/${kind}/${fileName ?? `${crypto.randomUUID()}.${ext}`}`;
  await uploadBytes(ref(storage, path), file, { contentType: types[ext] });
  return path;
}
export function loadDesignAsset(path: string) {
  return getBlob(ref(storage, path), 20 * 1024 * 1024);
}
export function designVersionsMatch(
  expected: unknown,
  current: unknown,
): boolean {
  function parts(value: unknown) {
    if (!value || typeof value !== "object") return null;
    const { seconds, nanoseconds = 0 } = value as {
      seconds?: unknown;
      nanoseconds?: unknown;
    };
    if (
      typeof seconds !== "number" ||
      !Number.isSafeInteger(seconds) ||
      typeof nanoseconds !== "number" ||
      !Number.isInteger(nanoseconds) ||
      nanoseconds < 0 ||
      nanoseconds >= 1_000_000_000
    )
      return null;
    return { seconds, nanoseconds };
  }
  const before = parts(expected),
    now = parts(current);
  return (
    !!before &&
    !!now &&
    before.seconds === now.seconds &&
    before.nanoseconds === now.nanoseconds
  );
}
export async function saveDesign(
  design: DesignTemplate,
  isNew = false,
): Promise<DesignTemplate> {
  const values = designSchema.parse(design);
  const prefix = `designs/${design.id}/`;
  if (
    !values.originalPath.startsWith(prefix + "images/") ||
    (values.backgroundPath &&
      !values.backgroundPath.startsWith(prefix + "images/")) ||
    values.fontAssets.some((f) => !f.path.startsWith(prefix + "fonts/"))
  )
    throw new Error("Los archivos deben pertenecer a este diseño.");
  const user = auth.currentUser;
  if (!user)
    throw new Error("Ingresa como administrador para guardar el diseño.");
  const designRef = doc(db, "designs", design.id);
  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(designRef);
    if (isNew) {
      if (current.exists())
        throw new Error(
          "Este diseño ya existe. Recarga la lista y abre su versión guardada.",
        );
      transaction.set(designRef, {
        ...values,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }
    if (!current.exists())
      throw new Error("El diseño ya no existe. Recarga la lista de diseños.");
    if (current.data().deleting === true)
      throw new Error("Este diseño se está eliminando y no admite cambios.");
    if (!designVersionsMatch(design.updatedAt, current.data().updatedAt))
      throw new Error(
        "El diseño cambió en otra sesión. Recarga el diseño antes de guardar tus cambios.",
      );
    transaction.update(designRef, { ...values, updatedAt: serverTimestamp() });
  });
  const saved = await getDocFromServer(designRef);
  if (!saved.exists())
    throw new Error(
      "El diseño ya no está disponible. Recarga la lista de diseños.",
    );
  return { ...saved.data(), id: saved.id } as DesignTemplate;
}
export async function deleteDesign(designId: string): Promise<void> {
  validateDesignId(designId);
  if (!auth.currentUser)
    throw new Error("Ingresa como administrador para eliminar el diseño.");
  const designRef = doc(db, "designs", designId);
  const current = await getDocFromServer(designRef);
  if (!current.exists()) return;
  if (current.data().deleting !== true)
    await updateDoc(designRef, { deleting: true });

  const folders = ["images", "fonts"].map(
    (folder) => `designs/${designId}/${folder}/`,
  );
  const listings = await Promise.allSettled(
    folders.map((folder) => listAll(ref(storage, folder))),
  );
  const assets: StorageReference[] = [];
  const listingErrors: unknown[] = [];
  listings.forEach((result, index) => {
    if (result.status === "rejected") {
      listingErrors.push(result.reason);
      return;
    }
    if (result.value.prefixes.length)
      listingErrors.push(
        new Error(
          "El diseño contiene carpetas inesperadas. Contacta al equipo para revisarlo.",
        ),
      );
    for (const asset of result.value.items) {
      const name = asset.fullPath.slice(folders[index].length);
      if (
        !asset.fullPath.startsWith(folders[index]) ||
        !name ||
        name.includes("/")
      )
        listingErrors.push(
          new Error("No se pudo verificar la ruta de un archivo del diseño."),
        );
      else assets.push(asset);
    }
  });
  if (listingErrors.length) throw listingErrors[0];

  const deletions = await Promise.allSettled(
    assets.map((asset) => deleteObject(asset)),
  );
  const failed = deletions.filter(
    (result): result is PromiseRejectedResult =>
      result.status === "rejected" &&
      (result.reason as { code?: string })?.code !== "storage/object-not-found",
  );
  if (failed.length)
    throw new Error(
      `No se pudieron eliminar ${failed.length} archivos. Vuelve a intentar la eliminación. ${designError(failed[0].reason)}`,
    );
  await deleteDoc(designRef);
}

export function watchDesignUsage(
  designId: string,
  next: (usage: DesignUsage[]) => void,
  error: (e: Error) => void,
) {
  validateDesignId(designId);
  return onSnapshot(
    collection(db, "designUsage", designId, "orders"),
    (snapshot) =>
      next(
        snapshot.docs
          .map(
            (entry) => ({ ...entry.data(), orderId: entry.id }) as DesignUsage,
          )
          .sort(
            (a, b) =>
              (b.usedAt?.seconds ?? 0) - (a.usedAt?.seconds ?? 0) ||
              (b.usedAt?.nanoseconds ?? 0) - (a.usedAt?.nanoseconds ?? 0),
          ),
      ),
    error,
  );
}
export async function analyzeDesign(id: string): Promise<TextRegion[]> {
  const result = await httpsCallable<
    { designId: string },
    { regions: TextRegion[] }
  >(functions, "analyzeDesign", { timeout: 180000 })({ designId: id });
  return z.array(textRegionSchema).max(80).parse(result.data.regions);
}
export function designError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  if (code === "storage/unauthorized")
    return "No tienes permisos para acceder a los diseños.";
  if (code === "storage/retry-limit-exceeded")
    return "La conexión con Storage tardó demasiado. Revisa tu internet y vuelve a intentar.";
  if (
    code === "storage/bucket-not-found" ||
    code === "storage/project-not-found"
  )
    return "Storage todavía no está disponible. Vuelve a intentar más tarde.";
  if (code === "functions/not-found")
    return "El análisis con IA todavía no está disponible en el servidor.";
  if (code === "functions/unavailable" || code === "functions/internal")
    return "No se pudo analizar la imagen. Puedes agregar las zonas manualmente o volver a intentar.";
  if (error instanceof z.ZodError)
    return error.issues[0]?.message || "Revisa los datos del diseño.";
  return error instanceof Error
    ? error.message
    : "No se pudo completar la acción.";
}
