import { z } from "zod";
import { resolveReception } from "../functions/src/reception-data.js";

const text = (max = 160) =>
  z.string().trim().max(max, "El texto es demasiado largo.");
export const invitationSchema = z
  .object({
    customerName: text(100).min(3, "Escribe tu nombre y apellido."),
    phone: text(24)
      .min(7, "Escribe un celular válido.")
      .regex(/^[+\d\s()-]+$/, "Usa solo números y el prefijo de país.")
      .refine((value) => {
        const count = (value.match(/\d/g) || []).length;
        return count >= 7 && count <= 15;
      }, "El celular debe tener entre 7 y 15 números."),
    graduate: text().min(3, "Escribe el nombre de la persona graduada."),
    father: text(),
    mother: text(),
    school: text().min(2, "Escribe la unidad educativa."),
    eventDate: text(10).min(10, "Selecciona la fecha."),
    eventTime: text(5).min(5, "Selecciona la hora."),
    venue: text().min(2, "Escribe el lugar."),
    address: text(300).min(3, "Escribe la dirección."),
    reception: z.boolean(),
    receptionSamePlace: z.boolean().optional(),
    receptionVenue: text(),
    receptionAddress: text(300),
    sponsors: z
      .array(
        z.object({
          type: text(60).min(1, "Escribe el tipo de padrino."),
          name: text().min(3, "Escribe su nombre completo."),
        }),
      )
      .max(7),
    city: text(100).min(2, "Escribe la ciudad."),
    year: z.number().int().min(2020).max(2100),
    quantity: z
      .number()
      .int()
      .min(1, "La cantidad mínima es 1.")
      .max(10000, "La cantidad máxima es 10.000."),
    notes: text(1500),
  })
  .superRefine((v, ctx) => {
    const reception = resolveReception(v);
    if (reception.enabled && !reception.samePlace && !reception.venue)
      ctx.addIssue({
        code: "custom",
        path: ["receptionVenue"],
        message: "Escribe el lugar de la recepción.",
      });
    if (reception.enabled && !reception.samePlace && !reception.address)
      ctx.addIssue({
        code: "custom",
        path: ["receptionAddress"],
        message: "Escribe la dirección de la recepción.",
      });
  });
export type Invitation = z.infer<typeof invitationSchema>;
export const emptyInvitation: Invitation = {
  customerName: "",
  phone: "",
  graduate: "",
  father: "",
  mother: "",
  school: "",
  eventDate: "",
  eventTime: "",
  venue: "",
  address: "",
  reception: false,
  receptionSamePlace: true,
  receptionVenue: "",
  receptionAddress: "",
  sponsors: [],
  city: "",
  year: 2026,
  quantity: 100,
  notes: "",
};
export const statusLabels = {
  received: "Por revisar",
  confirmed: "Confirmado",
  production: "En producción",
  ready: "Listo para entregar",
  delivered: "Entregado",
} as const;
export type OrderStatus = keyof typeof statusLabels;
export interface Order {
  id: string;
  ownerId: string;
  code: string;
  customerName: string;
  phone: string;
  details: Invitation;
  requestedQuantity: number;
  confirmedQuantity: number | null;
  unitPriceCents: number;
  depositCents: number;
  status: OrderStatus;
  adminNotes: string;
  deliveryDate?: string;
  createdAt: { seconds: number } | null;
  updatedAt: { seconds: number } | null;
  clientRevision?: number;
  clientEditedAt?: { seconds: number } | null;
}
export interface Profile {
  uid: string;
  name: string;
  email: string;
  phone?: string;
  kind?: "client" | "team";
  enabled?: boolean;
  deleting?: boolean;
  createdAt?: unknown;
}
export interface Admin {
  uid: string;
  email: string;
  name: string;
  role: "owner" | "admin";
}
export function money(cents: number) {
  return new Intl.NumberFormat("es-BO", {
    style: "currency",
    currency: "BOB",
  }).format(cents / 100);
}
export function totals(
  order: Pick<Order, "confirmedQuantity" | "unitPriceCents" | "depositCents">,
) {
  const total = (order.confirmedQuantity ?? 0) * order.unitPriceCents;
  return { total, balance: Math.max(0, total - order.depositCents) };
}
export function financeValid(quantity: number, price: number, deposit: number) {
  return (
    Number.isInteger(quantity) &&
    quantity > 0 &&
    quantity <= 10000 &&
    Number.isInteger(price) &&
    price >= 0 &&
    price <= 1000000 &&
    Number.isInteger(deposit) &&
    deposit >= 0 &&
    deposit <= quantity * price
  );
}
export function deliveryDateValid(value: string) {
  if (value === "") return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]),
    month = Number(match[2]),
    day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
  );
}
export const publicUrl = "https://sxmmy123.github.io/Invitaciones/#/nuevo";
