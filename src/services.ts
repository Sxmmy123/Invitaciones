import { auth, authReady, db } from "./firebase";
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocsFromServer,
  runTransaction,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  financeValid,
  deliveryDateValid,
  invitationSchema,
  type Admin,
  type Invitation,
  type Order,
  type OrderStatus,
  type Profile,
} from "./model";
import { clientCredentials } from "./username";
import { z } from "zod";
import { missingInvitationFields } from "../functions/src/invitation-data.js";

const pendingLocationFields = new Set(["address", "city", "receptionAddress"]);
export const adminInvitationSchema = z
  .object({
    ...invitationSchema.shape,
    address: z
      .string()
      .trim()
      .max(300)
      .refine(
        (value) => value === "" || value.length >= 3,
        "Escribe una dirección válida o déjala pendiente.",
      ),
    city: z
      .string()
      .trim()
      .max(100)
      .refine(
        (value) => value === "" || value.length >= 2,
        "Escribe una ciudad válida o déjala pendiente.",
      ),
  })
  .superRefine((details, context) => {
    for (const missing of missingInvitationFields(details)) {
      if (
        pendingLocationFields.has(missing.field) &&
        details[missing.field as "address" | "city" | "receptionAddress"] === ""
      )
        continue;
      context.addIssue({
        code: "custom",
        path: missing.field.split("."),
        message: `Revisa ${missing.label.toLocaleLowerCase("es")}.`,
      });
    }
  });

export async function registerClient(name: string, phoneInput: string) {
  const credentials = await clientCredentials(name);
  const phone = invitationSchema.shape.phone.parse(phoneInput);
  await authReady;
  try {
    const current = auth.currentUser;
    // Resume signup if Authentication succeeded before the profile was saved.
    const incomplete =
      current?.email === credentials.email &&
      !(await getDoc(doc(db, "users", current.uid))).exists();
    const result = incomplete
      ? { user: current! }
      : current?.isAnonymous
        ? await linkWithCredential(
            current,
            EmailAuthProvider.credential(
              credentials.email,
              credentials.password,
            ),
          )
        : await createUserWithEmailAndPassword(
            auth,
            credentials.email,
            credentials.password,
          );
    await updateProfile(result.user, { displayName: credentials.name });
    await setDoc(doc(db, "users", result.user.uid), {
      name: credentials.name,
      phone,
      email: credentials.email,
      kind: "client",
      enabled: true,
      createdAt: serverTimestamp(),
    });
    return result.user;
  } catch (e) {
    if (
      ["auth/email-already-in-use", "auth/credential-already-in-use"].includes(
        (e as { code?: string }).code || "",
      )
    )
      throw new Error(
        "Este nombre ya está registrado. Usa Ingresar si es tu cuenta; si pertenece a otra persona, añade tu segundo apellido.",
      );
    throw e;
  }
}
export async function loginClient(name: string) {
  const credentials = await clientCredentials(name);
  await authReady;
  let result;
  try {
    result = await signInWithEmailAndPassword(
      auth,
      credentials.email,
      credentials.password,
    );
  } catch (e) {
    if (
      [
        "auth/invalid-credential",
        "auth/user-not-found",
        "auth/wrong-password",
      ].includes((e as { code?: string }).code || "")
    )
      throw new Error(
        "No encontramos ese nombre. Escríbelo igual que al registrarte o elige Registrarme.",
      );
    throw e;
  }
  const ref = doc(db, "users", result.user.uid);
  const profile = await getDoc(ref);
  if (!profile.exists()) {
    throw new Error(
      "Tu registro quedó incompleto. Elige Registrarse y añade tu celular para continuar.",
    );
  } else if (profile.data().enabled === false) {
    throw new Error(
      "El administrador deshabilitó este acceso. Contacta al equipo si necesitas otra modificación.",
    );
  }
  return result.user;
}
export async function register(name: string, email: string, password: string) {
  await authReady;
  const current = auth.currentUser;
  const result = current?.isAnonymous
    ? await linkWithCredential(
        current,
        EmailAuthProvider.credential(email.trim(), password),
      )
    : await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(result.user, { displayName: name.trim() });
  await setDoc(
    doc(db, "users", result.user.uid),
    {
      name: name.trim(),
      email: result.user.email,
      kind: "team",
      createdAt: serverTimestamp(),
    },
    { merge: true },
  );
  // Linking keeps the same UID and therefore all anonymous orders.
  try {
    await sendEmailVerification(result.user);
  } catch {
    /* Account creation succeeded; allow verification retry from account. */
  }
  return result.user;
}
export async function login(email: string, password: string) {
  await authReady;
  return signInWithEmailAndPassword(auth, email.trim(), password);
}
export async function logout() {
  await signOut(auth);
}
export async function resetPassword(email: string) {
  await sendPasswordResetEmail(auth, email.trim());
}
export async function createOrder(values: Invitation) {
  const details = invitationSchema.parse(values);
  const user = auth.currentUser;
  if (!user) throw new Error("Ingresa con tu nombre antes de enviar.");
  const code = "INV-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const result = doc(db, "orders", "cliente-" + user.uid);
  await runTransaction(db, async (transaction) => {
    if ((await transaction.get(result)).exists())
      throw Object.assign(
        new Error(
          "Tu invitación ya se envió desde otro dispositivo. Vuelve a cargar la página para revisar los datos guardados.",
        ),
        { code: "invita/already-submitted" },
      );
    transaction.set(result, {
      ownerId: user.uid,
      code,
      customerName: details.customerName,
      phone: details.phone,
      details,
      requestedQuantity: details.quantity,
      confirmedQuantity: null,
      unitPriceCents: 0,
      depositCents: 0,
      status: "received",
      adminNotes: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.update(doc(db, "users", user.uid), { phone: details.phone });
  });
  return { id: result.id, code, revision: 0 };
}
export async function getOrder(id: string) {
  const snap = await getDoc(doc(db, "orders", id));
  if (!snap.exists()) throw new Error("No encontramos esta invitación.");
  return { ...snap.data(), id: snap.id } as Order;
}
export async function getClientOrders(uid: string) {
  const snap = await getDocsFromServer(
    query(collection(db, "orders"), where("ownerId", "==", uid)),
  );
  return snap.docs
    .map((d) => ({ ...d.data(), id: d.id }) as Order)
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
}
export async function updateClientOrder(
  id: string,
  values: Invitation,
  expectedRevision?: number,
) {
  if (!navigator.onLine)
    throw new Error("Necesitas conexión para guardar los cambios.");
  const details = invitationSchema.parse(values);
  const ref = doc(db, "orders", id);
  return runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists() || snap.data().ownerId !== auth.currentUser?.uid)
      throw new Error("No puedes modificar esta invitación.");
    const revision = snap.data().clientRevision || 0;
    if (expectedRevision !== undefined && revision !== expectedRevision)
      throw Object.assign(
        new Error(
          "La invitación cambió en otro dispositivo. Tu borrador está guardado; vuelve a cargar para revisar las dos versiones.",
        ),
        { code: "invita/conflict" },
      );
    transaction.update(ref, {
      details,
      customerName: details.customerName,
      phone: details.phone,
      requestedQuantity: details.quantity,
      updatedAt: serverTimestamp(),
      clientEditedAt: serverTimestamp(),
      clientRevision: revision + 1,
    });
    transaction.update(doc(db, "users", auth.currentUser!.uid), {
      phone: details.phone,
    });
    return revision + 1;
  });
}
export async function updateAdminOrderDetails(
  id: string,
  values: Invitation,
  expectedRevision: number,
) {
  if (!navigator.onLine)
    throw new Error("Necesitas conexión para guardar los cambios.");
  const user = auth.currentUser;
  if (!user)
    throw new Error("Ingresa como administrador para editar la invitación.");
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    throw new Error(
      "Vuelve a abrir la invitación antes de guardar los cambios.",
    );
  const details = adminInvitationSchema.parse(values);
  const orderRef = doc(db, "orders", id);
  return runTransaction(db, async (transaction) => {
    const membership = await transaction.get(doc(db, "admins", user.uid));
    if (!membership.exists())
      throw new Error(
        "No tienes permisos para editar datos como administrador.",
      );
    const current = await transaction.get(orderRef);
    if (!current.exists()) throw new Error("No encontramos esta invitación.");
    const revision = current.data().clientRevision || 0;
    if (revision !== expectedRevision)
      throw Object.assign(
        new Error(
          "La invitación cambió en otra sesión. Vuelve a abrirla para revisar los datos antes de guardar.",
        ),
        { code: "invita/conflict" },
      );
    transaction.update(orderRef, {
      details,
      customerName: details.customerName,
      phone: details.phone,
      requestedQuantity: details.quantity,
      clientRevision: revision + 1,
      clientEditedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return revision + 1;
  });
}
export function watchOrders(
  uid: string,
  admin: boolean,
  next: (orders: Order[]) => void,
  error: (e: Error) => void,
) {
  const source = admin
    ? collection(db, "orders")
    : query(collection(db, "orders"), where("ownerId", "==", uid));
  return onSnapshot(
    source,
    (snap) =>
      next(
        snap.docs
          .map((d) => ({ ...d.data(), id: d.id }) as Order)
          .sort(
            (a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0),
          ),
      ),
    error,
  );
}
export function watchAdmin(
  uid: string,
  next: (admin: Admin | null) => void,
  error: (e: Error) => void,
) {
  return onSnapshot(
    doc(db, "admins", uid),
    (d) => next(d.exists() ? ({ ...d.data(), uid } as Admin) : null),
    error,
  );
}
export function watchProfile(
  uid: string,
  next: (profile: Profile | null) => void,
  error: (e: Error) => void,
) {
  return onSnapshot(
    doc(db, "users", uid),
    (snap) => next(snap.exists() ? ({ ...snap.data(), uid } as Profile) : null),
    error,
  );
}
export function watchEditReceipts(
  uid: string,
  next: (receipts: Record<string, number>) => void,
  error: (e: Error) => void,
) {
  return onSnapshot(
    collection(db, "admins", uid, "editReceipts"),
    (snap) =>
      next(
        Object.fromEntries(
          snap.docs.map((d) => [d.id, d.data().revision as number]),
        ),
      ),
    error,
  );
}
export async function acknowledgeClientEdit(uid: string, order: Order) {
  const ref = doc(db, "admins", uid, "editReceipts", order.id);
  await runTransaction(db, async (transaction) => {
    const previous = await transaction.get(ref);
    transaction.set(ref, {
      revision: Math.max(
        previous.data()?.revision || 0,
        order.clientRevision || 0,
      ),
      readAt: serverTimestamp(),
    });
  });
}
export async function updateOrder(
  id: string,
  changes: {
    confirmedQuantity: number;
    unitPriceCents: number;
    depositCents: number;
    status: OrderStatus;
    adminNotes: string;
    deliveryDate: string;
  },
) {
  if (!navigator.onLine)
    throw new Error("Necesitas conexión para guardar los cambios.");
  if (
    !financeValid(
      changes.confirmedQuantity,
      changes.unitPriceCents,
      changes.depositCents,
    )
  )
    throw new Error(
      "Revisa la cantidad y los importes. El adelanto no puede superar el total.",
    );
  if (!deliveryDateValid(changes.deliveryDate))
    throw new Error("Selecciona una fecha de entrega válida.");
  await updateDoc(doc(db, "orders", id), {
    ...changes,
    updatedAt: serverTimestamp(),
  });
}
export function watchUsers(
  next: (users: Profile[]) => void,
  error: (e: Error) => void,
) {
  return onSnapshot(
    collection(db, "users"),
    (snap) =>
      next(snap.docs.map((d) => ({ ...d.data(), uid: d.id }) as Profile)),
    error,
  );
}
export function watchAdmins(
  next: (admins: Admin[]) => void,
  error: (e: Error) => void,
) {
  return onSnapshot(
    collection(db, "admins"),
    (snap) => next(snap.docs.map((d) => ({ ...d.data(), uid: d.id }) as Admin)),
    error,
  );
}
export async function grantAdmin(profile: Profile) {
  if (
    profile.kind === "client" ||
    !profile.email ||
    profile.email.endsWith("@acceso.invita.invalid")
  )
    throw new Error(
      "El equipo debe registrarse con correo y contraseña desde el acceso de administración.",
    );
  const current = await getDoc(doc(db, "admins", profile.uid));
  if (current.exists()) return;
  await setDoc(doc(db, "admins", profile.uid), {
    name: profile.name,
    email: profile.email,
    role: "admin",
    createdAt: serverTimestamp(),
    createdBy: auth.currentUser!.uid,
  });
}
export async function setClientEnabled(profile: Profile, enabled: boolean) {
  if (profile.kind !== "client")
    throw new Error("Solo puedes cambiar el acceso de un cliente.");
  await updateDoc(doc(db, "users", profile.uid), { enabled });
}
export function errorMessage(error: unknown) {
  const code = (error as { code?: string })?.code;
  const messages: Record<string, string> = {
    "auth/invalid-credential": "El correo o la contraseña no son correctos.",
    "auth/email-already-in-use":
      "Este correo ya tiene una cuenta. Ingresa con ella.",
    "auth/credential-already-in-use":
      "Este correo ya tiene una cuenta. Tu pedido sigue guardado en esta sesión. Usa otro correo para conservarlo.",
    "auth/weak-password": "Usa una contraseña de al menos 8 caracteres.",
    "auth/operation-not-allowed":
      "El ingreso todavía no está habilitado. Contacta al administrador.",
    "auth/too-many-requests":
      "Hubo demasiados intentos. Espera un momento y vuelve a intentar.",
    "auth/network-request-failed":
      "No hay conexión. Revisa tu internet e intenta de nuevo.",
    "permission-denied": "No tienes permisos para realizar esta acción.",
    unavailable:
      "No podemos conectar con el servicio. Intenta de nuevo en unos momentos.",
  };
  return (
    (code && messages[code]) ||
    (error instanceof Error
      ? error.message
      : "No se pudo completar la acción. Intenta de nuevo.")
  );
}
