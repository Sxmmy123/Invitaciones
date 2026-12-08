import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  auth: { currentUser: { uid: "owner" } as { uid: string } | null },
  call: vi.fn(),
  callable: vi.fn(),
}));
vi.mock("../src/firebase", () => ({ app: {}, auth: mock.auth }));
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: (...args: unknown[]) => {
    mock.callable(...args);
    return mock.call;
  },
}));
import {
  createAdministrator,
  deleteManagedUser,
} from "../src/account-services";

const input = () => ({
  name: "  Persona   Prueba  ",
  email: "  EQUIPO@example.com  ",
  password: "  prueba temporal 42  ",
});
beforeEach(() => {
  vi.clearAllMocks();
  mock.auth.currentUser = { uid: "owner" };
  vi.stubGlobal("navigator", { onLine: true });
  mock.call.mockResolvedValue({
    data: {
      uid: "new-admin",
      name: "Persona Prueba",
      email: "equipo@example.com",
    },
  });
});
describe("Gestión de cuentas desde el panel", () => {
  it("crea por callable sin cambiar la sesión y conserva exactamente la contraseña", async () => {
    await expect(createAdministrator(input())).resolves.toEqual({
      uid: "new-admin",
      name: "Persona Prueba",
      email: "equipo@example.com",
    });
    expect(mock.callable).toHaveBeenCalledWith({}, "createAdministrator", {
      timeout: 120_000,
    });
    expect(mock.call).toHaveBeenCalledExactlyOnceWith({
      name: "Persona Prueba",
      email: "equipo@example.com",
      password: input().password,
    });
    expect(mock.auth.currentUser?.uid).toBe("owner");
  });
  it("rechaza sesiones ausentes, falta de conexión y entradas inválidas antes de enviar", async () => {
    mock.auth.currentUser = null;
    await expect(createAdministrator(input())).rejects.toThrow("Ingresa");
    mock.auth.currentUser = { uid: "owner" };
    vi.stubGlobal("navigator", { onLine: false });
    await expect(createAdministrator(input())).rejects.toThrow("conexión");
    vi.stubGlobal("navigator", { onLine: true });
    for (const invalid of [
      { name: "Persona" },
      { email: "correo incorrecto" },
      { email: "cliente@acceso.invita.invalid" },
      { password: "corta" },
    ])
      await expect(
        createAdministrator({ ...input(), ...invalid }),
      ).rejects.toThrow("Revisa");
    expect(mock.call).not.toHaveBeenCalled();
  });
  it("un correo ya existente no provoca reintentos ni otra operación", async () => {
    const error = Object.assign(new Error("El correo ya está registrado."), {
      code: "functions/already-exists",
    });
    mock.call.mockRejectedValueOnce(error);
    await expect(createAdministrator(input())).rejects.toBe(error);
    expect(mock.call).toHaveBeenCalledTimes(1);
    expect(mock.auth.currentUser?.uid).toBe("owner");
  });
  it("elimina sólo el UID elegido y comprueba la confirmación del servidor", async () => {
    mock.call.mockResolvedValueOnce({
      data: { uid: "client-one", deleted: true },
    });
    await expect(deleteManagedUser("client-one")).resolves.toEqual({
      uid: "client-one",
      deleted: true,
    });
    expect(mock.callable).toHaveBeenCalledWith({}, "deleteManagedUser", {
      timeout: 120_000,
    });
    expect(mock.call).toHaveBeenCalledExactlyOnceWith({ uid: "client-one" });
    expect(mock.auth.currentUser?.uid).toBe("owner");
    mock.call.mockResolvedValueOnce({ data: { uid: "other", deleted: true } });
    await expect(deleteManagedUser("client-one")).rejects.toThrow("confirmar");
  });
  it("no permite eliminar la sesión propia ni rutas ajenas", async () => {
    for (const uid of ["owner", "other/owner", "", "a".repeat(129)])
      await expect(deleteManagedUser(uid)).rejects.toThrow();
    expect(mock.call).not.toHaveBeenCalled();
  });
  it("no interpreta una respuesta incompleta como una cuenta creada", async () => {
    mock.call.mockResolvedValueOnce({ data: { uid: "new-admin" } });
    await expect(createAdministrator(input())).rejects.toThrow("confirmar");
  });
});
