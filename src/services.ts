import { auth, authReady, db } from "./firebase";
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  financeValid,
  invitationSchema,
  type Admin,
  type Invitation,
  type Order,
  type OrderStatus,
  type Profile,
} from "./model";

export async function startGuest(name: string) {
  await authReady;
  if (!auth.currentUser) await signInAnonymously(auth);
  if (auth.currentUser?.isAnonymous)
    await updateProfile(auth.currentUser, { displayName: name.trim() });
  return auth.currentUser!;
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
  const user = await startGuest(details.customerName);
  const code = "INV-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const result = await addDoc(collection(db, "orders"), {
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
  return { id: result.id, code };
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
export async function updateOrder(
  id: string,
  changes: {
    confirmedQuantity: number;
    unitPriceCents: number;
    depositCents: number;
    status: OrderStatus;
    adminNotes: string;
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
