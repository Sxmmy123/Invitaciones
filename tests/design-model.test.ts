import { describe, expect, it } from "vitest";
import {
  designSchema,
  newTextRegion,
  orderDesignValues,
  resolveRegionText,
  textRegionSchema,
} from "../src/design-model";
import { emptyInvitation, type Order } from "../src/model";

const order: Order = {
  id: "order",
  ownerId: "owner",
  code: "INV-12345678",
  customerName: "Samuel Valencia",
  phone: "70000000",
  details: {
    ...emptyInvitation,
    graduate: "María López",
    father: "José López",
    mother: "Ana Pérez",
    eventDate: "2026-12-07",
    sponsors: [{ type: "Torta", name: "Luisa Díaz" }],
  },
  requestedQuantity: 100,
  confirmedQuantity: 80,
  unitPriceCents: 0,
  depositCents: 0,
  status: "received",
  adminNotes: "",
  createdAt: null,
  updatedAt: null,
};
describe("datos para los diseños", () => {
  it("reemplaza todas las repeticiones sin tocar el texto fijo", () => {
    const region = {
      ...newTextRegion(),
      field: "template",
      textTemplate:
        "{{graduate}} junto a {{father}} y {{mother}}. ¡Felicidades, {{graduate}}!",
    };
    expect(resolveRegionText(region, order)).toBe(
      "María López junto a José López y Ana Pérez. ¡Felicidades, María López!",
    );
    expect(resolveRegionText({ ...region, field: "graduate" }, order)).toBe(
      "María López",
    );
  });
  it("separa la fecha sin depender del huso horario y usa cantidad confirmada", () => {
    expect(orderDesignValues(order)).toMatchObject({
      eventDay: "7",
      eventMonth: "diciembre",
      eventYear: "2026",
      eventDate: "7 de diciembre de 2026",
      quantity: "80",
    });
  });
  it("no inventa padrinos ni recepción cuando esos datos están vacíos", () => {
    expect(orderDesignValues(order)).toMatchObject({
      sponsor1Type: "Torta",
      sponsor1Name: "Luisa Díaz",
      sponsor7Name: "",
      receptionVenue: "",
      receptionAddress: "",
    });
  });
  it("resuelve la recepción contra el lugar principal actual, sin usar copias antiguas", () => {
    const samePlaceOrder = {
      ...order,
      details: {
        ...order.details,
        reception: true,
        receptionSamePlace: true,
        venue: "Teatro nuevo",
        address: "Calle nueva 123",
        receptionVenue: "Copia antigua",
        receptionAddress: "Dirección antigua",
      },
    };
    expect(orderDesignValues(samePlaceOrder)).toMatchObject({
      receptionVenue: "Teatro nuevo",
      receptionAddress: "Calle nueva 123",
    });
    samePlaceOrder.details.venue = "Otro teatro";
    expect(
      resolveRegionText(
        { ...newTextRegion(), field: "receptionVenue" },
        samePlaceOrder,
      ),
    ).toBe("Otro teatro");
    expect(
      orderDesignValues({
        ...samePlaceOrder,
        details: { ...samePlaceOrder.details, receptionSamePlace: false },
      }),
    ).toMatchObject({
      receptionVenue: "Copia antigua",
      receptionAddress: "Dirección antigua",
    });
  });
  it("trata la frase antigua de mismo lugar como una referencia y no como texto a imprimir", () => {
    const { receptionSamePlace: _unused, ...legacy } = order.details;
    expect(
      orderDesignValues({
        ...order,
        details: {
          ...legacy,
          venue: "Salón principal",
          address: "Av. Central 123",
          reception: true,
          receptionVenue: "En el mismo establecimiento",
          receptionAddress: "",
        },
      }),
    ).toMatchObject({
      receptionVenue: "Salón principal",
      receptionAddress: "Av. Central 123",
    });
  });
  it("rechaza campos desconocidos y zonas fuera de la imagen", () => {
    const region = newTextRegion();
    expect(
      textRegionSchema.safeParse({ ...region, field: "password" }).success,
    ).toBe(false);
    expect(
      textRegionSchema.safeParse({ ...region, x: 90, width: 80 }).success,
    ).toBe(false);
    expect(
      textRegionSchema.safeParse({ ...region, color: "red;url(...)" }).success,
    ).toBe(false);
  });
  it("no permite exportar una plantilla con tamaño de impresión inválido", () => {
    const design = {
      name: "Modelo uno",
      width: 1000,
      height: 1400,
      printWidthMm: 0,
      printHeightMm: 297,
      originalPath: "designs/one/images/test.png",
      backgroundPath: "",
      fontAssets: [],
      regions: [],
    };
    expect(designSchema.safeParse(design).success).toBe(false);
  });
});
