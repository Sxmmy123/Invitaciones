import { describe, expect, it } from "vitest";
import {
  emptyInvitation,
  financeValid,
  invitationSchema,
  totals,
} from "../src/model";

const valid = {
  ...emptyInvitation,
  customerName: "Cliente Prueba",
  phone: "70012345",
  graduate: "Graduada Prueba",
  school: "Colegio Prueba",
  eventDate: "2026-12-18",
  eventTime: "18:00",
  venue: "Teatro municipal",
  address: "Av. Central 123",
  city: "La Paz",
};
describe("Formulario y cuentas del pedido", () => {
  it("acepta una invitación sin recepción ni padrinos", () =>
    expect(invitationSchema.safeParse(valid).success).toBe(true));
  it("exige números reales en el celular y acepta prefijo y separadores", () => {
    expect(invitationSchema.shape.phone.safeParse("-------").success).toBe(
      false,
    );
    expect(
      invitationSchema.shape.phone.safeParse("1234567890123456").success,
    ).toBe(false);
    expect(
      invitationSchema.shape.phone.safeParse("+591 (700) 12-345").success,
    ).toBe(true);
  });
  it("permite direcciones vacías incluso cuando la recepción está en otro lugar", () =>
    expect(
      invitationSchema.safeParse({
        ...valid,
        reception: true,
        receptionSamePlace: false,
        receptionVenue: "Salón",
        address: "",
        receptionAddress: "",
      }).success,
    ).toBe(true));
  it("valida direcciones opcionales y mantiene obligatorios los lugares y la ciudad", () => {
    expect(invitationSchema.shape.address.parse("  ")).toBe("");
    for (const address of ["", "123", "a".repeat(300)])
      expect(invitationSchema.safeParse({ ...valid, address }).success).toBe(
        true,
      );
    for (const address of ["x", "ab", "a".repeat(301)])
      expect(invitationSchema.safeParse({ ...valid, address }).success).toBe(
        false,
      );
    for (const receptionAddress of ["", "x", "a".repeat(300)])
      expect(
        invitationSchema.safeParse({
          ...valid,
          reception: true,
          receptionSamePlace: false,
          receptionVenue: "Salón",
          receptionAddress,
        }).success,
      ).toBe(true);
    expect(
      invitationSchema.safeParse({
        ...valid,
        receptionAddress: "a".repeat(301),
      }).success,
    ).toBe(false);
    for (const invalid of [{ venue: "" }, { city: "" }])
      expect(invitationSchema.safeParse({ ...valid, ...invalid }).success).toBe(
        false,
      );
    expect(
      invitationSchema.safeParse({
        ...valid,
        reception: true,
        receptionSamePlace: false,
        receptionVenue: "",
        receptionAddress: "",
      }).success,
    ).toBe(false);
  });
  it("usa el lugar principal para la recepción sin pedirlo otra vez", () => {
    const details = { ...valid, reception: true, receptionSamePlace: true };
    expect(invitationSchema.safeParse(details).success).toBe(true);
    expect(
      invitationSchema.safeParse({ ...details, address: "" }).success,
    ).toBe(true);
    expect(
      invitationSchema.safeParse({
        ...details,
        receptionSamePlace: false,
        receptionVenue: "Salón",
        receptionAddress: "Otra avenida 123",
      }).success,
    ).toBe(true);
  });
  it("conserva el significado de recepciones antiguas sin añadirles una preferencia", () => {
    const { receptionSamePlace: _unused, ...legacy } = valid;
    const samePlace = invitationSchema.parse({
      ...legacy,
      reception: true,
      receptionVenue: "En el mismo establecimiento",
      receptionAddress: "",
    });
    expect(Object.hasOwn(samePlace, "receptionSamePlace")).toBe(false);
    expect(
      invitationSchema.safeParse({
        ...legacy,
        reception: true,
        receptionVenue: "Salón diferente",
        receptionAddress: "",
      }).success,
    ).toBe(true);
  });
  it("ignora la ubicación de una recepción desactivada y valida el tipo de la preferencia", () => {
    expect(
      invitationSchema.safeParse({
        ...valid,
        reception: false,
        receptionSamePlace: false,
      }).success,
    ).toBe(true);
    expect(
      invitationSchema.safeParse({
        ...valid,
        receptionSamePlace: "sí",
      }).success,
    ).toBe(false);
  });
  it("rechaza cantidades negativas o decimales", () => {
    expect(invitationSchema.safeParse({ ...valid, quantity: -3 }).success).toBe(
      false,
    );
    expect(
      invitationSchema.safeParse({ ...valid, quantity: 1.5 }).success,
    ).toBe(false);
  });
  it("no acepta filas incompletas de padrinos", () =>
    expect(
      invitationSchema.safeParse({
        ...valid,
        sponsors: [{ type: "Torta", name: "" }],
      }).success,
    ).toBe(false));
  it("calcula el saldo en centavos sin errores de punto flotante", () =>
    expect(
      totals({ confirmedQuantity: 3, unitPriceCents: 333, depositCents: 500 }),
    ).toEqual({ total: 999, balance: 499 }));
  it("impide registrar un adelanto superior al total", () => {
    expect(financeValid(100, 200, 20001)).toBe(false);
    expect(financeValid(100, 200, 20000)).toBe(true);
  });
});
