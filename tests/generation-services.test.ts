import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyInvitation, type Order } from "../src/model";
import type { DesignTemplate } from "../src/design-model";
const fake = vi.hoisted(() => ({
  call: vi.fn(),
  save: vi.fn(),
  load: vi.fn(),
  listener: undefined as undefined | ((snapshot: unknown) => void),
}));
vi.mock("../src/firebase", () => ({ app: {}, db: {} }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: () => fake.call,
}));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, name: string) => name,
  where: (...args: unknown[]) => args,
  query: (...args: unknown[]) => args,
  onSnapshot: (_: unknown, callback: typeof fake.listener) => {
    fake.listener = callback;
    return () => {};
  },
}));
vi.mock("../src/artwork-services", () => ({ saveOrderArtwork: fake.save }));
vi.mock("../src/design-services", () => ({ loadDesignAsset: fake.load }));
import {
  generateInvitationAlternatives,
  saveGeneratedAlternative,
  watchOrderGenerations,
  type GenerationResult,
} from "../src/generation-services";
const order: Order = {
  id: "order-one",
  ownerId: "client",
  code: "INV-12345678",
  customerName: "Cliente Prueba",
  phone: "70000000",
  details: {
    ...emptyInvitation,
    customerName: "Cliente Prueba",
    phone: "70000000",
    graduate: "María Prueba",
    school: "Colegio Prueba",
    eventDate: "2026-12-20",
    eventTime: "14:20",
    venue: "Salón Prueba",
    address: "Avenida Prueba 123",
    city: "La Paz",
    quantity: 42,
  },
  requestedQuantity: 42,
  confirmedQuantity: 40,
  unitPriceCents: 350,
  depositCents: 10000,
  status: "received",
  adminNotes: "",
  clientRevision: 2,
  createdAt: null,
  updatedAt: null,
};
const design = { id: "design-one" } as DesignTemplate;
function result(): GenerationResult {
  return {
    generationId: "generation-one",
    designId: design.id,
    designName: "Diseño Prueba",
    clientRevision: 2,
    confirmedQuantity: 40,
    printWidthMm: 210,
    printHeightMm: 280,
    alternatives: Array.from({ length: 3 }, (_, index) => ({
      id: "alternativa-" + (index + 1),
      path: `orders/${order.id}/alternatives/generation-one/alternativa-${index + 1}.png`,
      width: 900,
      height: 1200,
    })),
  };
}
let bitmap: { width: number; height: number; close: ReturnType<typeof vi.fn> };
let canvas: {
  width: number;
  height: number;
  getContext: () => { drawImage: ReturnType<typeof vi.fn> };
};
beforeEach(() => {
  vi.clearAllMocks();
  fake.listener = undefined;
  fake.call.mockResolvedValue({ data: result() });
  fake.load.mockResolvedValue(new Blob(["png"]));
  fake.save.mockResolvedValue({ path: "orders/order-one/artwork/final.png" });
  bitmap = { width: 900, height: 1200, close: vi.fn() };
  canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }) };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => bitmap),
  );
  vi.stubGlobal("document", { createElement: () => canvas });
});
afterEach(() => vi.unstubAllGlobals());
describe("Generación de alternativas por pedido", () => {
  it("bloquea datos pendientes antes de cualquier llamada de IA", async () => {
    await expect(
      generateInvitationAlternatives(
        { ...order, details: { ...order.details, city: "", address: "" } },
        design,
      ),
    ).rejects.toThrow("Ciudad");
    expect(fake.call).not.toHaveBeenCalled();
  });
  it("permite generar y guardar sin direcciones, incluso con recepción en otro lugar", async () => {
    const withoutAddresses: Order = {
      ...order,
      details: {
        ...order.details,
        address: "",
        reception: true,
        receptionSamePlace: false,
        receptionVenue: "Otro salón",
        receptionAddress: "",
      },
    };
    const generated = await generateInvitationAlternatives(
      withoutAddresses,
      design,
    );
    expect(fake.call).toHaveBeenCalledOnce();
    await saveGeneratedAlternative(
      withoutAddresses,
      generated,
      generated.alternatives[0],
    );
    expect(fake.save).toHaveBeenCalledOnce();
  });
  it("envía identificadores y revisión, sin mandar datos sensibles desde el cliente", async () => {
    const generated = await generateInvitationAlternatives(
      order,
      design,
      "  Mover el título  ",
    );
    expect(generated.alternatives).toHaveLength(3);
    expect(fake.call).toHaveBeenCalledWith({
      orderId: order.id,
      designId: design.id,
      expectedRevision: 2,
      expectedQuantity: 40,
      adjustments: "Mover el título",
    });
  });
  it("rechaza resultados parciales y rutas de otro pedido", async () => {
    const incomplete = result();
    incomplete.alternatives.pop();
    fake.call.mockResolvedValue({ data: incomplete });
    await expect(generateInvitationAlternatives(order, design)).rejects.toThrow(
      "tres alternativas",
    );
    const unrelated = result();
    unrelated.alternatives[0].path =
      "orders/other/alternatives/generation-one/alternativa-1.png";
    fake.call.mockResolvedValue({ data: unrelated });
    await expect(generateInvitationAlternatives(order, design)).rejects.toThrow(
      "este pedido",
    );
  });
  it("no guarda ni descarga alternativas de una revisión o cantidad anterior", async () => {
    const generated = result();
    generated.clientRevision = 1;
    await expect(
      saveGeneratedAlternative(order, generated, generated.alternatives[0]),
    ).rejects.toThrow("pedido cambió");
    generated.clientRevision = 2;
    generated.confirmedQuantity = 42;
    await expect(
      saveGeneratedAlternative(order, generated, generated.alternatives[0]),
    ).rejects.toThrow("pedido cambió");
    expect(fake.load).not.toHaveBeenCalled();
    expect(fake.save).not.toHaveBeenCalled();
  });
  it("impide seleccionar una imagen ajena y conserva la imagen final anterior", async () => {
    const generated = result();
    await expect(
      saveGeneratedAlternative(order, generated, {
        ...generated.alternatives[0],
        id: "otro",
      }),
    ).rejects.toThrow("Elige una");
    expect(fake.load).not.toHaveBeenCalled();
    expect(fake.save).not.toHaveBeenCalled();
  });
  it("comprueba las dimensiones del archivo real y libera el bitmap al fallar", async () => {
    bitmap.width = 1;
    const generated = result();
    await expect(
      saveGeneratedAlternative(order, generated, generated.alternatives[0]),
    ).rejects.toThrow("no coincide");
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(fake.save).not.toHaveBeenCalled();
    expect(canvas.width).toBe(0);
  });
  it("guarda la opción elegida usando la transacción existente y libera sus recursos", async () => {
    const generated = result();
    await saveGeneratedAlternative(order, generated, generated.alternatives[1]);
    expect(fake.load).toHaveBeenCalledWith(generated.alternatives[1].path);
    expect(fake.save).toHaveBeenCalledWith(
      order,
      expect.objectContaining({
        id: design.id,
        name: generated.designName,
        printWidthMm: 210,
        printHeightMm: 280,
      }),
      canvas,
    );
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });
  it("el historial sólo expone generaciones completas", () => {
    const next = vi.fn(),
      error = vi.fn();
    watchOrderGenerations(order.id, next, error);
    fake.listener!({
      docs: [
        { id: "pending", data: () => ({ status: "pending" }) },
        {
          id: "generation-one",
          data: () => ({ ...result(), status: "completed" }),
        },
      ],
    });
    expect(next).toHaveBeenCalledWith([
      expect.objectContaining({
        generationId: "generation-one",
        alternatives: expect.any(Array),
      }),
    ]);
    expect(error).not.toHaveBeenCalled();
  });
});
