import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignTemplate } from "../src/design-model";
import { emptyInvitation, type Order } from "../src/model";

type Document = Record<string, unknown>;
type Reference = { path: string };
type Write = { reference: Reference; data: Document; replace: boolean };
const fake = vi.hoisted(() => ({
  documents: new Map<string, Document>(),
  uploads: [] as { path: string; type: string; size: number }[],
  commits: 0,
  clock: 0,
  auth: { currentUser: { uid: "admin" } },
  storage: {},
  readBack: vi.fn(),
  commitError: null as Error | null,
}));

vi.mock("../src/firebase", () => ({ app: {}, db: {}, auth: fake.auth }));
vi.mock("firebase/storage", () => ({
  getStorage: () => fake.storage,
  ref: (_storage: unknown, path: string) => ({ path }),
  uploadBytes: vi.fn(
    async (
      reference: Reference,
      blob: Blob,
      metadata: { contentType: string },
    ) => {
      fake.uploads.push({
        path: reference.path,
        type: metadata.contentType,
        size: blob.size,
      });
    },
  ),
}));
vi.mock("firebase/firestore", () => {
  const snapshot = (reference: Reference) => ({
    exists: () => fake.documents.has(reference.path),
    data: () => structuredClone(fake.documents.get(reference.path)),
  });
  return {
    doc: (_db: unknown, ...segments: string[]) => ({
      path: segments.join("/"),
    }),
    onSnapshot: vi.fn(),
    serverTimestamp: () => ({ serverTimestamp: true }),
    getDocFromServer: fake.readBack,
    runTransaction: async (
      _db: unknown,
      callback: (transaction: {
        get: (reference: Reference) => Promise<ReturnType<typeof snapshot>>;
        set: (reference: Reference, data: Document) => void;
        update: (reference: Reference, data: Document) => void;
      }) => Promise<void>,
    ) => {
      const writes: Write[] = [];
      await callback({
        get: async (reference) => {
          if (writes.length)
            throw new Error("Las lecturas deben preceder a las escrituras.");
          return snapshot(reference);
        },
        set: (reference, data) => {
          writes.push({ reference, data, replace: true });
        },
        update: (reference, data) => {
          writes.push({ reference, data, replace: false });
        },
      });
      if (fake.commitError) throw fake.commitError;
      const timestamp = { seconds: 1_700_000_000, nanoseconds: ++fake.clock };
      const committed = new Map(fake.documents);
      for (const write of writes) {
        if (!write.replace && !committed.has(write.reference.path))
          throw new Error("Documento inexistente.");
        const data = Object.fromEntries(
          Object.entries(write.data).map(([key, value]) => [
            key,
            value && typeof value === "object" && "serverTimestamp" in value
              ? timestamp
              : structuredClone(value),
          ]),
        );
        committed.set(
          write.reference.path,
          write.replace
            ? data
            : { ...committed.get(write.reference.path), ...data },
        );
      }
      fake.documents.clear();
      for (const [path, data] of committed) fake.documents.set(path, data);
      fake.commits += 1;
    },
  };
});

import { saveOrderArtwork } from "../src/artwork-services";

const order: Order = {
  id: "order-one",
  ownerId: "client",
  code: "INV-1234ABCD",
  customerName: "Samuel Valencia",
  phone: "70012345",
  details: {
    ...emptyInvitation,
    customerName: "Samuel Valencia",
    phone: "70012345",
  },
  requestedQuantity: 100,
  confirmedQuantity: null,
  unitPriceCents: 0,
  depositCents: 0,
  status: "received",
  adminNotes: "",
  clientRevision: 0,
  createdAt: null,
  updatedAt: null,
};
const designVersion = { seconds: 500, nanoseconds: 123 };
const design: DesignTemplate = {
  id: "design-one",
  name: "Graduación elegante",
  width: 1200,
  height: 1800,
  printWidthMm: 148,
  printHeightMm: 210,
  originalPath: "designs/design-one/images/original.png",
  backgroundPath: "",
  fontAssets: [],
  regions: [],
  createdBy: "admin",
  updatedAt: designVersion,
};
const canvas = () =>
  ({
    width: 20,
    height: 30,
    toBlob: (callback: BlobCallback, type?: string) =>
      callback(new Blob(["PNG"], { type })),
  }) as HTMLCanvasElement;

beforeEach(() => {
  fake.documents.clear();
  fake.uploads.length = 0;
  fake.commits = 0;
  fake.clock = 0;
  fake.readBack.mockReset();
  fake.readBack.mockResolvedValue({ exists: () => false });
  fake.commitError = null;
  const { id: orderId, ...orderData } = structuredClone(order);
  const { id: designId, ...designData } = structuredClone(design);
  fake.documents.set(`orders/${orderId}`, orderData);
  fake.documents.set(`designs/${designId}`, designData);
});

describe("Imagen final e historial del diseño sin servicios externos", () => {
  it("guarda el PNG canónico y cuenta el primer pedido del diseño", async () => {
    const saved = await saveOrderArtwork(order, design, canvas());
    expect(saved).toMatchObject({
      orderId: order.id,
      designId: design.id,
      clientRevision: 0,
      confirmedQuantity: 100,
      createdBy: "admin",
    });
    expect(saved.createdAt).toBeNull();
    expect(fake.documents.get("orderArtwork/order-one")).toEqual({
      ...saved,
      createdAt: { seconds: 1_700_000_000, nanoseconds: 1 },
    });
    expect(fake.documents.get("designs/design-one")?.useCount).toBe(1);
    expect(
      fake.documents.get("designUsage/design-one/orders/order-one"),
    ).toMatchObject({
      orderId: order.id,
      customerName: order.customerName,
      code: order.code,
    });
    expect(fake.uploads).toEqual([
      { path: saved.path, type: "image/png", size: 3 },
    ]);
    expect(saved.path).toMatch(/^orders\/order-one\/artwork\/[\da-f-]+\.png$/);
  });

  it("reemplaza la imagen del mismo par sin duplicar usos ni cambiar la versión del diseño", async () => {
    const first = await saveOrderArtwork(order, design, canvas());
    const second = await saveOrderArtwork(order, design, canvas());
    const currentDesign = fake.documents.get("designs/design-one")!;
    expect(currentDesign.useCount).toBe(1);
    expect(currentDesign.updatedAt).toEqual(designVersion);
    expect(currentDesign.lastUsedAt).toEqual({
      seconds: 1_700_000_000,
      nanoseconds: 2,
    });
    expect(
      fake.documents.get("designUsage/design-one/orders/order-one")?.usedAt,
    ).toEqual(currentDesign.lastUsedAt);
    expect(fake.documents.get("orderArtwork/order-one")?.path).toBe(
      second.path,
    );
    expect(second.path).not.toBe(first.path);
    expect(fake.uploads).toHaveLength(2);
  });

  it("confirma el guardado aunque otra lectura todavía indique documento inexistente", async () => {
    fake.readBack.mockResolvedValue({ exists: () => false });
    const saved = await saveOrderArtwork(order, design, canvas());
    expect(saved.path).toBe(fake.documents.get("orderArtwork/order-one")?.path);
    expect(fake.commits).toBe(1);
    expect(fake.uploads).toHaveLength(1);
    expect(fake.documents.get("designs/design-one")?.useCount).toBe(1);
    expect(fake.readBack).not.toHaveBeenCalled();
  });

  it("no convierte una lectura posterior sin red en otro intento de subir y contar", async () => {
    fake.readBack.mockRejectedValue(
      new Error("Red interrumpida tras el commit"),
    );
    const saved = await saveOrderArtwork(order, design, canvas());
    expect(saved.createdAt).toBeNull();
    expect(fake.commits).toBe(1);
    expect(fake.uploads).toHaveLength(1);
    expect(fake.documents.get("designs/design-one")?.useCount).toBe(1);
    expect(fake.readBack).not.toHaveBeenCalled();
  });

  it("sí informa un fallo de la transacción y no confirma un documento que no se guardó", async () => {
    fake.commitError = new Error("No se pudo confirmar la transacción");
    await expect(saveOrderArtwork(order, design, canvas())).rejects.toThrow(
      "No se pudo confirmar la transacción",
    );
    expect(fake.commits).toBe(0);
    expect(fake.documents.has("orderArtwork/order-one")).toBe(false);
    expect(fake.documents.has("designUsage/design-one/orders/order-one")).toBe(
      false,
    );
    expect(fake.documents.get("designs/design-one")?.useCount).toBeUndefined();
  });

  it("incrementa el contador al utilizar el mismo diseño en otro pedido", async () => {
    await saveOrderArtwork(order, design, canvas());
    const another = { ...order, id: "order-two", requestedQuantity: 80 };
    fake.documents.set("orders/order-two", { ...another });
    await saveOrderArtwork(another, design, canvas());
    expect(fake.documents.get("designs/design-one")?.useCount).toBe(2);
    expect(fake.documents.has("designUsage/design-one/orders/order-one")).toBe(
      true,
    );
    expect(fake.documents.has("designUsage/design-one/orders/order-two")).toBe(
      true,
    );
  });

  it.each([
    { scenario: "revisión del cliente", changes: { clientRevision: 1 } },
    { scenario: "cantidad confirmada", changes: { confirmedQuantity: 90 } },
    { scenario: "cantidad solicitada", changes: { requestedQuantity: 120 } },
  ])(
    "rechaza una imagen obsoleta por $scenario y conserva la imagen anterior",
    async ({ changes }) => {
      const previous = await saveOrderArtwork(order, design, canvas());
      fake.documents.set("orders/order-one", {
        ...fake.documents.get("orders/order-one"),
        ...changes,
      });
      await expect(saveOrderArtwork(order, design, canvas())).rejects.toThrow(
        "Los datos o la cantidad del pedido cambiaron",
      );
      expect(fake.documents.get("orderArtwork/order-one")).toEqual({
        ...previous,
        createdAt: { seconds: 1_700_000_000, nanoseconds: 1 },
      });
      expect(fake.documents.get("designs/design-one")?.useCount).toBe(1);
      expect(fake.commits).toBe(1);
    },
  );

  it("rechaza un diseño en eliminación sin crear arte final ni historial", async () => {
    fake.documents.set("designs/design-one", {
      ...fake.documents.get("designs/design-one"),
      deleting: true,
    });
    await expect(saveOrderArtwork(order, design, canvas())).rejects.toThrow(
      "se está eliminando",
    );
    expect(fake.documents.has("orderArtwork/order-one")).toBe(false);
    expect(fake.documents.has("designUsage/design-one/orders/order-one")).toBe(
      false,
    );
    expect(fake.documents.get("designs/design-one")?.useCount).toBeUndefined();
    expect(fake.commits).toBe(0);
  });
});
