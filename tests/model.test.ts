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
  it("exige dirección cuando hay recepción", () =>
    expect(
      invitationSchema.safeParse({
        ...valid,
        reception: true,
        receptionVenue: "Salón",
      }).success,
    ).toBe(false));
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
