import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyInvitation } from "../src/model";

const mock = vi.hoisted(() => ({
  auth: { currentUser: { uid: "admin-one" } as { uid: string } | null },
  membership: true,
  order: { clientRevision: 2 } as Record<string, unknown>,
  exists: true,
  update: vi.fn(),
}));
vi.mock("../src/firebase", () => ({
  auth: mock.auth,
  authReady: Promise.resolve(),
  db: {},
}));
vi.mock("firebase/auth", () => ({
  createUserWithEmailAndPassword: vi.fn(),
  EmailAuthProvider: {},
  linkWithCredential: vi.fn(),
  sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...parts: string[]) => parts.join("/"),
  runTransaction: (_db: unknown, action: (transaction: unknown) => unknown) =>
    action({
      get: async (path: string) =>
        path.startsWith("admins/")
          ? { exists: () => mock.membership }
          : { exists: () => mock.exists, data: () => mock.order },
      update: mock.update,
    }),
  serverTimestamp: () => "SERVER_TIMESTAMP",
  collection: vi.fn(),
  getDoc: vi.fn(),
  getDocsFromServer: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: vi.fn(),
}));
import {
  adminInvitationSchema,
  updateAdminOrderDetails,
} from "../src/services";

const details = () => ({
  ...emptyInvitation,
  customerName: "Cliente Prueba",
  phone: "70012345",
  graduate: "Graduada Prueba",
  school: "Colegio",
  eventDate: "2028-02-29",
  eventTime: "18:00",
  venue: "Teatro",
  address: "",
  city: "",
  reception: true,
  receptionSamePlace: false,
  receptionVenue: "Salón",
  receptionAddress: "",
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("navigator", { onLine: true });
  mock.auth.currentUser = { uid: "admin-one" };
  mock.membership = true;
  mock.exists = true;
  mock.order = { clientRevision: 2, ownerId: "client-one", depositCents: 500 };
});
describe("Corrección de datos por administración", () => {
  it("acepta recepción en el mismo lugar sin campos duplicados y ciudad pendiente", () => {
    expect(
      adminInvitationSchema.safeParse({
        ...details(),
        receptionSamePlace: true,
        receptionVenue: "",
        receptionAddress: "",
      }).success,
    ).toBe(true);
    expect(
      adminInvitationSchema.safeParse({
        ...details(),
        receptionSamePlace: "sí",
      }).success,
    ).toBe(false);
  });
  it("permite direcciones opcionales y ciudad pendiente, pero exige datos válidos y una recepción con lugar", () => {
    expect(adminInvitationSchema.safeParse(details()).success).toBe(true);
    for (const invalid of [
      { address: "x" },
      { address: "ab" },
      { address: "a".repeat(301) },
      { receptionAddress: "a".repeat(301) },
      { city: "x" },
      { eventDate: "2027-02-29" },
      { eventTime: "24:00" },
      { receptionVenue: "" },
      { graduate: "" },
    ])
      expect(
        adminInvitationSchema.safeParse({ ...details(), ...invalid }).success,
      ).toBe(false);
    expect(
      adminInvitationSchema.safeParse({
        ...details(),
        address: "123",
        receptionAddress: "x",
      }).success,
    ).toBe(true);
  });
  it("incrementa revisión y avisa sin escribir identidad, perfil, finanzas ni estado", async () => {
    await expect(updateAdminOrderDetails("one", details(), 2)).resolves.toBe(3);
    expect(mock.update).toHaveBeenCalledTimes(1);
    expect(mock.update).toHaveBeenCalledWith("orders/one", {
      details: details(),
      customerName: "Cliente Prueba",
      phone: "70012345",
      requestedQuantity: 100,
      clientRevision: 3,
      clientEditedAt: "SERVER_TIMESTAMP",
      updatedAt: "SERVER_TIMESTAMP",
    });
    expect(mock.order.ownerId).toBe("client-one");
    expect(mock.order.depositCents).toBe(500);
  });
  it("rechaza revisiones desactualizadas antes de escribir", async () => {
    await expect(
      updateAdminOrderDetails("one", details(), 1),
    ).rejects.toMatchObject({ code: "invita/conflict" });
    expect(mock.update).not.toHaveBeenCalled();
  });
  it("verifica membresía actual, existencia y sesión, incluso si la UI permitió abrir", async () => {
    mock.membership = false;
    await expect(updateAdminOrderDetails("one", details(), 2)).rejects.toThrow(
      "permisos",
    );
    mock.membership = true;
    mock.exists = false;
    await expect(updateAdminOrderDetails("one", details(), 2)).rejects.toThrow(
      "No encontramos",
    );
    mock.auth.currentUser = null;
    await expect(updateAdminOrderDetails("one", details(), 2)).rejects.toThrow(
      "Ingresa",
    );
    expect(mock.update).not.toHaveBeenCalled();
  });
  it("admite la primera revisión de pedidos antiguos y bloquea guardado offline", async () => {
    mock.order = { ownerId: "client-one" };
    await expect(updateAdminOrderDetails("one", details(), 0)).resolves.toBe(1);
    vi.stubGlobal("navigator", { onLine: false });
    await expect(updateAdminOrderDetails("one", details(), 1)).rejects.toThrow(
      "conexión",
    );
    expect(mock.update).toHaveBeenCalledTimes(1);
  });
});
