import {
  collection,
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { getStorage, ref, uploadBytes, getBlob } from "firebase/storage";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, auth, db } from "./firebase";
import {
  designSchema,
  textRegionSchema,
  type DesignTemplate,
  type TextRegion,
} from "./design-model";
import { z } from "zod";

const storage = getStorage(app);
storage.maxOperationRetryTime = 45_000;
storage.maxUploadRetryTime = 90_000;
const functions = getFunctions(app, "southamerica-east1");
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
) {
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
  const path = `designs/${id}/${kind}/${crypto.randomUUID()}.${ext}`;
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
