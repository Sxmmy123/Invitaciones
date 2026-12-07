import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { currentUser: { uid: "admin" } as { uid: string } | null },
  storage: {},
  uploadBytes: vi.fn(),
  getBlob: vi.fn(),
  listAll: vi.fn(),
  deleteObject: vi.fn(),
  getDocFromServer: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  onSnapshot: vi.fn(),
  runTransaction: vi.fn(),
  transactionGet: vi.fn(),
  transactionSet: vi.fn(),
  transactionUpdate: vi.fn(),
  callable: vi.fn(),
}));
vi.mock("../src/firebase", () => ({ app: {}, db: {}, auth: mocks.auth }));
vi.mock("firebase/storage", () => ({
  getStorage: () => mocks.storage,
  ref: (_storage: unknown, fullPath: string) => ({ fullPath }),
  uploadBytes: mocks.uploadBytes,
  getBlob: mocks.getBlob,
  listAll: mocks.listAll,
  deleteObject: mocks.deleteObject,
}));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...parts: string[]) => ({ path: parts.join("/") }),
  collection: (_db: unknown, ...parts: string[]) => ({ path: parts.join("/") }),
  serverTimestamp: () => ({ serverTimestamp: true }),
  getDocFromServer: mocks.getDocFromServer,
  updateDoc: mocks.updateDoc,
  deleteDoc: mocks.deleteDoc,
  onSnapshot: mocks.onSnapshot,
  runTransaction: mocks.runTransaction,
}));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: () => mocks.callable,
}));

import {
  deleteDesign,
  saveDesign,
  uploadDesignAsset,
  watchDesignUsage,
} from "../src/design-services";
import type { DesignTemplate, DesignUsage } from "../src/design-model";

const template: DesignTemplate = {
  id: "one",
  name: "Diseño de prueba",
  width: 1200,
  height: 1800,
  printWidthMm: 210,
  printHeightMm: 315,
  originalPath: "designs/one/images/original.png",
  backgroundPath: "",
  fontAssets: [],
  regions: [],
  createdBy: "admin",
  createdAt: { seconds: 1 },
  updatedAt: { seconds: 2 },
};
const snapshot = (data: Record<string, unknown> | null) => ({
  exists: () => data !== null,
  data: () => data,
  id: "one",
});
const file = () =>
  new File(["image-fixture"], "original.png", { type: "image/png" });
const storageFailure = (code: string) =>
  Object.assign(new Error("Storage failure"), { code });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.currentUser = { uid: "admin" };
  mocks.getDocFromServer.mockResolvedValue(snapshot(template));
  mocks.listAll.mockResolvedValue({ items: [], prefixes: [] });
  mocks.uploadBytes.mockResolvedValue({});
  mocks.updateDoc.mockResolvedValue(undefined);
  mocks.deleteDoc.mockResolvedValue(undefined);
  mocks.deleteObject.mockResolvedValue(undefined);
  mocks.runTransaction.mockImplementation(async (_db, run) =>
    run({
      get: mocks.transactionGet,
      set: mocks.transactionSet,
      update: mocks.transactionUpdate,
    }),
  );
});

describe("subidas privadas e idempotentes", () => {
  it("reutiliza el mismo objeto si el servidor recibió la imagen y se perdió su confirmación", async () => {
    mocks.uploadBytes.mockRejectedValueOnce(new Error("lost acknowledgment"));
    await expect(
      uploadDesignAsset("one", file(), "images", "original.png"),
    ).rejects.toThrow("lost acknowledgment");
    await expect(
      uploadDesignAsset("one", file(), "images", "original.png"),
    ).resolves.toBe("designs/one/images/original.png");
    expect(
      mocks.uploadBytes.mock.calls.map(([asset]) => asset.fullPath),
    ).toEqual([
      "designs/one/images/original.png",
      "designs/one/images/original.png",
    ]);
  });

  it("rechaza IDs, rutas y extensiones ajenas antes de subir bytes", async () => {
    for (const [id, name] of [
      ["../other", "original.png"],
      ["one", "../original.png"],
      ["one", "nested/original.png"],
      ["one", "original.jpg"],
      ["one", "https://example.com/x.png"],
    ])
      await expect(
        uploadDesignAsset(id, file(), "images", name),
      ).rejects.toThrow();
    expect(mocks.uploadBytes).not.toHaveBeenCalled();
  });

  it("mantiene nombres independientes para los callers existentes sin cuarto argumento", async () => {
    const first = await uploadDesignAsset("one", file(), "images");
    const second = await uploadDesignAsset("one", file(), "images");
    expect(first).toMatch(/^designs\/one\/images\/[A-Za-z0-9_-]+\.png$/);
    expect(first).not.toBe(second);
  });
});

describe("eliminación acotada y recuperable", () => {
  it("exige sesión y un ID válido antes de consultar Firestore o Storage", async () => {
    mocks.auth.currentUser = null;
    await expect(deleteDesign("one")).rejects.toThrow("Ingresa");
    mocks.auth.currentUser = { uid: "admin" };
    await expect(deleteDesign("../other")).rejects.toThrow("válido");
    expect(mocks.getDocFromServer).not.toHaveBeenCalled();
    expect(mocks.listAll).not.toHaveBeenCalled();
  });

  it("marca el diseño y elimina sólo images/fonts antes de borrar su documento", async () => {
    const events: string[] = [];
    mocks.updateDoc.mockImplementation(async () => {
      events.push("marked");
    });
    mocks.listAll.mockImplementation(async (folder) => {
      events.push("listed");
      return {
        items: [
          {
            fullPath:
              folder.fullPath +
              (folder.fullPath.includes("images")
                ? "original.png"
                : "font.ttf"),
          },
        ],
        prefixes: [],
      };
    });
    mocks.deleteObject.mockImplementation(async () => {
      events.push("file-deleted");
    });
    mocks.deleteDoc.mockImplementation(async () => {
      events.push("document-deleted");
    });
    await deleteDesign("one");
    expect(events[0]).toBe("marked");
    expect(events.at(-1)).toBe("document-deleted");
    expect(mocks.updateDoc).toHaveBeenCalledWith(
      { path: "designs/one" },
      { deleting: true },
    );
    expect(mocks.listAll.mock.calls.map(([folder]) => folder.fullPath)).toEqual(
      ["designs/one/images/", "designs/one/fonts/"],
    );
    expect(
      mocks.deleteObject.mock.calls.map(([asset]) => asset.fullPath),
    ).toEqual([
      "designs/one/images/original.png",
      "designs/one/fonts/font.ttf",
    ]);
    expect(mocks.deleteDoc).toHaveBeenCalledWith({ path: "designs/one" });
  });

  it("inspecciona todos los borrados y conserva el documento ante un fallo parcial", async () => {
    mocks.listAll.mockImplementation(async (folder) => ({
      items: folder.fullPath.includes("images")
        ? [
            { fullPath: "designs/one/images/a.png" },
            { fullPath: "designs/one/images/b.png" },
          ]
        : [],
      prefixes: [],
    }));
    mocks.deleteObject.mockImplementation(async (asset) => {
      if (asset.fullPath.endsWith("a.png"))
        throw storageFailure("storage/unauthorized");
    });
    await expect(deleteDesign("one")).rejects.toThrow("1 archivos");
    expect(mocks.deleteObject).toHaveBeenCalledTimes(2);
    expect(mocks.deleteDoc).not.toHaveBeenCalled();
    expect(mocks.updateDoc).toHaveBeenCalledWith(
      { path: "designs/one" },
      { deleting: true },
    );
  });

  it("reintenta una eliminación pendiente y tolera archivos que ya desaparecieron", async () => {
    mocks.getDocFromServer.mockResolvedValue(
      snapshot({ ...template, deleting: true }),
    );
    mocks.listAll
      .mockResolvedValueOnce({
        items: [{ fullPath: "designs/one/images/a.png" }],
        prefixes: [],
      })
      .mockResolvedValueOnce({ items: [], prefixes: [] });
    mocks.deleteObject.mockRejectedValue(
      storageFailure("storage/object-not-found"),
    );
    await deleteDesign("one");
    expect(mocks.updateDoc).not.toHaveBeenCalled();
    expect(mocks.deleteDoc).toHaveBeenCalledTimes(1);
  });

  it("no elimina archivos si una carpeta falla al listar ni acepta rutas de otro diseño", async () => {
    mocks.listAll
      .mockRejectedValueOnce(storageFailure("storage/unauthorized"))
      .mockResolvedValueOnce({ items: [], prefixes: [] });
    await expect(deleteDesign("one")).rejects.toThrow();
    expect(mocks.listAll).toHaveBeenCalledTimes(2);
    expect(mocks.deleteObject).not.toHaveBeenCalled();
    expect(mocks.deleteDoc).not.toHaveBeenCalled();
    mocks.listAll.mockResolvedValue({
      items: [{ fullPath: "designs/other/images/x.png" }],
      prefixes: [],
    });
    await expect(deleteDesign("one")).rejects.toThrow("ruta");
    expect(mocks.deleteObject).not.toHaveBeenCalled();
  });

  it("un documento ausente no provoca listados ni borrados de carpetas", async () => {
    mocks.getDocFromServer.mockResolvedValue(snapshot(null));
    await deleteDesign("one");
    expect(mocks.listAll).not.toHaveBeenCalled();
    expect(mocks.deleteDoc).not.toHaveBeenCalled();
  });
});

describe("metadatos de uso de diseños", () => {
  it("no escribe contadores, fechas de uso ni estado de borrado al guardar contenido", async () => {
    mocks.transactionGet.mockResolvedValue(snapshot(null));
    await saveDesign(
      { ...template, useCount: 8, lastUsedAt: { seconds: 9 }, deleting: false },
      true,
    );
    const saved = mocks.transactionSet.mock.calls[0][1];
    expect(saved).not.toHaveProperty("useCount");
    expect(saved).not.toHaveProperty("lastUsedAt");
    expect(saved).not.toHaveProperty("deleting");
  });

  it("impide guardar contenido sobre un diseño pendiente de eliminación", async () => {
    mocks.transactionGet.mockResolvedValue(
      snapshot({ ...template, deleting: true }),
    );
    await expect(saveDesign(template)).rejects.toThrow("eliminando");
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });

  it("consulta únicamente el historial del diseño elegido y lo ordena por fecha", () => {
    const next = vi.fn<(usage: DesignUsage[]) => void>();
    watchDesignUsage("one", next, vi.fn());
    expect(mocks.onSnapshot.mock.calls[0][0]).toEqual({
      path: "designUsage/one/orders",
    });
    const callback = mocks.onSnapshot.mock.calls[0][1];
    callback({
      docs: [
        {
          id: "older",
          data: () => ({
            customerName: "Ana López",
            code: "INV-1",
            usedAt: { seconds: 10 },
          }),
        },
        {
          id: "newer",
          data: () => ({
            orderId: "ignored",
            customerName: "Luis Pérez",
            code: "INV-2",
            usedAt: { seconds: 20 },
          }),
        },
      ],
    });
    expect(next.mock.calls[0][0].map((entry) => entry.orderId)).toEqual([
      "newer",
      "older",
    ]);
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });
});
