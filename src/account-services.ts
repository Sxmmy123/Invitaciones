import { getFunctions, httpsCallable } from "firebase/functions";
import { app, auth } from "./firebase";

export interface NewAdministratorInput {
  name: string;
  email: string;
  password: string;
}
export interface CreatedAdministrator {
  uid: string;
  name: string;
  email: string;
}
const functions = getFunctions(app, "southamerica-east1");
const safeUid = (uid: unknown): uid is string =>
  typeof uid === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(uid);

function requireSession() {
  if (!auth.currentUser)
    throw new Error("Ingresa como administrador para gestionar usuarios.");
  if (!navigator.onLine)
    throw new Error("Necesitas conexión para gestionar usuarios.");
}

export async function createAdministrator(
  input: NewAdministratorInput,
): Promise<CreatedAdministrator> {
  requireSession();
  const name = input.name.trim().replace(/\s+/gu, " ");
  const email = input.email.trim().toLowerCase();
  if (
    name.length < 3 ||
    name.length > 100 ||
    !/\S+\s+\S+/u.test(name) ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) ||
    email.endsWith("@acceso.invita.invalid") ||
    typeof input.password !== "string" ||
    input.password.length < 8 ||
    input.password.length > 128
  )
    throw new Error(
      "Revisa el nombre completo, el correo y la contraseña de 8 a 128 caracteres.",
    );
  // The callable creates the other account; the current Firebase session stays intact.
  // Passwords are sent only in this TLS request and never stored in the application.
  const response = await httpsCallable<
    NewAdministratorInput,
    CreatedAdministrator
  >(functions, "createAdministrator", { timeout: 120_000 })({
    name,
    email,
    password: input.password,
  });
  const result = response.data;
  if (
    !result ||
    !safeUid(result.uid) ||
    result.email !== email ||
    result.name !== name
  )
    throw new Error(
      "No pudimos confirmar la nueva cuenta. Revisa la lista de usuarios antes de volver a intentar.",
    );
  return { uid: result.uid, name: result.name, email: result.email };
}

export async function deleteManagedUser(
  uid: string,
): Promise<{ uid: string; deleted: true }> {
  requireSession();
  if (!safeUid(uid) || uid === auth.currentUser!.uid)
    throw new Error("No puedes eliminar tu propia cuenta.");
  const response = await httpsCallable<
    { uid: string },
    { uid: string; deleted: true }
  >(functions, "deleteManagedUser", { timeout: 120_000 })({ uid });
  if (response.data?.uid !== uid || response.data.deleted !== true)
    throw new Error(
      "No pudimos confirmar la eliminación. Revisa la lista antes de volver a intentar.",
    );
  return { uid, deleted: true };
}
