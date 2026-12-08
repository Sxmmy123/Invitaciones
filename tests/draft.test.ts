import { describe, expect, it } from "vitest";
import {
  clearDraft,
  loadDraft,
  loadDraftView,
  saveDraft,
  saveDraftView,
  type DraftStorage,
} from "../src/draft";
import { emptyInvitation } from "../src/model";

const legacyEmpty = { ...emptyInvitation };
delete legacyEmpty.receptionSamePlace;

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
    expect(loadDraft("samuel", reopenedStorage)).toEqual({
      data,
      step: 2,
      mode: "full",
      baseRevision: null,
    });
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
    expect(draft?.mode).toBe("full");
    expect(draft?.baseRevision).toBeNull();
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
      mode: "full",
      baseRevision: null,
      data: {
        ...legacyEmpty,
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

  it("conserva la preferencia de recepción y no cambia borradores antiguos al abrirlos", () => {
    const storage = memoryStorage();
    for (const samePlace of [true, false]) {
      const data = {
        ...emptyInvitation,
        reception: true,
        receptionSamePlace: samePlace,
      };
      saveDraft("cliente", data, 1, storage);
      expect(loadDraft("cliente", storage)?.data).toEqual(data);
    }
    const legacy = {
      ...legacyEmpty,
      reception: true,
      receptionVenue: "Salón anterior",
    };
    storage.setItem(
      "invita-draft-cliente",
      JSON.stringify({ version: 1, data: legacy, baseRevision: 3 }),
    );
    const restored = loadDraft("cliente", storage)!;
    expect(restored.data).toStrictEqual(legacy);
    expect(Object.hasOwn(restored.data, "receptionSamePlace")).toBe(false);
    expect(restored.baseRevision).toBe(3);
  });

  it("recupera la vista elegida por usuario y pedido sin perder el paso", () => {
    const storage = memoryStorage();
    const data = { ...emptyInvitation, graduate: "Ana Valencia" };
    saveDraft("cliente:order:uno", data, 2, storage, "steps");
    saveDraft("cliente:order:dos", data, 0, storage, "full");
    expect(loadDraft("cliente:order:uno", storage)).toEqual({
      data,
      step: 2,
      mode: "steps",
      baseRevision: null,
    });
    expect(loadDraft("cliente:order:dos", storage)?.mode).toBe("full");
    storage.setItem(
      "invita-draft-cliente",
      JSON.stringify({ version: 1, data, step: 1 }),
    );
    expect(loadDraft("cliente", storage)).toEqual({
      data,
      step: 1,
      mode: "full",
      baseRevision: null,
    });
  });

  it("conserva la revisión base y trata los borradores anteriores como revisión desconocida", () => {
    const storage = memoryStorage();
    saveDraft("cliente:order:uno", emptyInvitation, 2, storage, "steps", 4);
    expect(loadDraft("cliente:order:uno", storage)?.baseRevision).toBe(4);
    saveDraft("cliente:order:uno", emptyInvitation, 2, storage, "steps", 0);
    expect(loadDraft("cliente:order:uno", storage)?.baseRevision).toBe(0);
    for (const revision of [undefined, null, -1, 1.5, "4"]) {
      storage.setItem(
        "invita-draft-cliente",
        JSON.stringify({
          version: 1,
          data: emptyInvitation,
          baseRevision: revision,
        }),
      );
      expect(loadDraft("cliente", storage)?.baseRevision).toBeNull();
    }
  });

  it("guarda solo preferencias al cambiar la vista sin crear una copia vieja de los datos", () => {
    const storage = memoryStorage();
    expect(saveDraftView("cliente:order:uno", 2, "steps", storage)).toBe(true);
    expect(loadDraft("cliente:order:uno", storage)).toBeNull();
    expect(loadDraftView("cliente:order:uno", storage)).toEqual({
      step: 2,
      mode: "steps",
    });
    expect(loadDraftView("cliente:order:dos", storage)).toBeNull();
    saveDraft("cliente:order:uno", emptyInvitation, 2, storage, "steps", 3);
    clearDraft("cliente:order:uno", storage);
    expect(loadDraftView("cliente:order:uno", storage)).toEqual({
      step: 2,
      mode: "steps",
    });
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
