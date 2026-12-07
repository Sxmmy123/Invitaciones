import { describe, expect, it } from "vitest";
import {
  clearDraft,
  loadDraft,
  saveDraft,
  type DraftStorage,
} from "../src/draft";
import { emptyInvitation } from "../src/model";

function memoryStorage(entries = new Map<string, string>()): DraftStorage {
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

describe("Borrador privado de la invitación", () => {
  it("guarda inmediatamente y recupera campos incompletos y paso tras reabrir", () => {
    const entries = new Map<string, string>();
    const storage = memoryStorage(entries);
    const data = {
      ...emptyInvitation,
      customerName: "Samuel Valencia",
      graduate: "Un nombre todavía incompleto ",
      sponsors: [{ type: "Torta", name: "" }],
      quantity: 0,
    };

    expect(saveDraft("samuel", data, 2, storage)).toBe(true);
    expect(entries.has("invita-draft-samuel")).toBe(true);
    const reopenedStorage = memoryStorage(entries);
    expect(loadDraft("samuel", reopenedStorage)).toEqual({ data, step: 2 });
  });

  it("conserva el cambio más reciente sin temporizadores", () => {
    const storage = memoryStorage();
    saveDraft("cliente", { ...emptyInvitation, city: "La Paz" }, 1, storage);
    saveDraft("cliente", { ...emptyInvitation, city: "El Alto" }, 3, storage);
    expect(loadDraft("cliente", storage)?.data.city).toBe("El Alto");
    expect(loadDraft("cliente", storage)?.step).toBe(3);
  });

  it("aísla usuarios y elimina únicamente el borrador del pedido enviado", () => {
    const storage = memoryStorage();
    saveDraft(
      "cliente-a",
      { ...emptyInvitation, graduate: "Cliente A" },
      1,
      storage,
    );
    saveDraft(
      "cliente-b",
      { ...emptyInvitation, graduate: "Cliente B" },
      2,
      storage,
    );
    storage.setItem("invita-draft-guest", "borrador anterior");

    expect(clearDraft("cliente-a", storage)).toBe(true);
    expect(loadDraft("cliente-a", storage)).toBeNull();
    expect(loadDraft("cliente-b", storage)?.data.graduate).toBe("Cliente B");
    expect(storage.getItem("invita-draft-guest")).toBe("borrador anterior");
  });

  it("recupera el formato anterior y lo actualiza en el siguiente guardado", () => {
    const storage = memoryStorage();
    storage.setItem(
      "invita-draft-cliente",
      JSON.stringify({
        ...emptyInvitation,
        father: "Padre de la graduada",
      }),
    );
    const draft = loadDraft("cliente", storage);
    expect(draft?.data.father).toBe("Padre de la graduada");
    expect(draft?.step).toBe(0);
    saveDraft("cliente", draft!.data, 1, storage);
    expect(JSON.parse(storage.getItem("invita-draft-cliente")!).version).toBe(
      1,
    );
  });

  it("normaliza tipos, filas dañadas y pasos fuera de rango sin exigir formulario completo", () => {
    const storage = memoryStorage();
    storage.setItem(
      "invita-draft-cliente",
      JSON.stringify({
        version: 1,
        step: 98,
        data: {
          graduate: "Ana",
          customerName: null,
          phone: { unexpected: true },
          quantity: "100",
          reception: "sí",
          sponsors: [
            null,
            123,
            { type: "Música", name: null },
            { name: "María" },
          ],
        },
      }),
    );
    expect(loadDraft("cliente", storage)).toEqual({
      step: 3,
      data: {
        ...emptyInvitation,
        graduate: "Ana",
        sponsors: [
          { type: "Música", name: "" },
          { type: "", name: "María" },
        ],
      },
    });
    saveDraft("cliente", emptyInvitation, -4, storage);
    expect(loadDraft("cliente", storage)?.step).toBe(0);
  });

  it("ignora JSON roto, valores sin formulario y versiones desconocidas", () => {
    const storage = memoryStorage();
    for (const raw of [
      "{",
      "null",
      "[]",
      "42",
      "{}",
      '{"version":2,"data":{}}',
    ]) {
      storage.setItem("invita-draft-cliente", raw);
      expect(loadDraft("cliente", storage)).toBeNull();
    }
    expect(loadDraft("no-existe", storage)).toBeNull();
  });

  it("no deja que almacenamiento bloqueado o lleno interrumpa el formulario", () => {
    const blockedStorage: DraftStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(loadDraft("cliente", blockedStorage)).toBeNull();
    expect(saveDraft("cliente", emptyInvitation, 0, blockedStorage)).toBe(
      false,
    );
    expect(clearDraft("cliente", blockedStorage)).toBe(false);
  });

  it("no crea un borrador compartido cuando no hay UID", () => {
    const entries = new Map<string, string>();
    const storage = memoryStorage(entries);
    expect(saveDraft("", emptyInvitation, 0, storage)).toBe(false);
    expect(loadDraft(" ", storage)).toBeNull();
    expect(clearDraft("", storage)).toBe(false);
    expect(entries.size).toBe(0);
  });
});
