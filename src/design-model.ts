import { z } from "zod";
import type { Order } from "./model";
import { resolveReception } from "../functions/src/reception-data.js";

export const designFields = [
  ["graduate", "Graduado/a"],
  ["father", "Padre"],
  ["mother", "Madre"],
  ["school", "Unidad educativa"],
  ["eventDate", "Fecha"],
  ["eventDay", "Día"],
  ["eventMonth", "Mes"],
  ["eventYear", "Año"],
  ["eventTime", "Hora"],
  ["venue", "Lugar"],
  ["address", "Dirección"],
  ["receptionVenue", "Lugar de recepción"],
  ["receptionAddress", "Dirección de recepción"],
  ["city", "Ciudad"],
  ["year", "Promoción / año"],
  ["customerName", "Nombre del cliente"],
  ["phone", "Celular"],
  ["quantity", "Cantidad"],
  ["sponsors", "Todos los padrinos"],
  ...Array.from({ length: 7 }, (_, i) => [
    [`sponsor${i + 1}Type`, `Padrino ${i + 1}: tipo`],
    [`sponsor${i + 1}Name`, `Padrino ${i + 1}: nombre`],
  ]).flat(),
  ["template", "Texto con varios datos"],
] as const;
export type DesignField = (typeof designFields)[number][0];
const fieldNames = designFields.map(([key]) => key);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const textRegionSchema = z
  .object({
    id: z.string().min(1).max(80),
    field: z
      .string()
      .refine((v) => fieldNames.includes(v), "Elige un dato válido"),
    originalText: z.string().max(4000),
    textTemplate: z.string().max(4000),
    x: z.number().min(0).max(99.9),
    y: z.number().min(0).max(99.9),
    width: z.number().positive().max(100),
    height: z.number().positive().max(100),
    fontFamily: z.string().min(1).max(100),
    fontSize: z.number().min(1).max(2000),
    color: hex,
    backgroundColor: z.union([hex, z.literal("")]),
    align: z.enum(["left", "center", "right"]),
    fontWeight: z.union([z.literal(400), z.literal(700)]),
    italic: z.boolean(),
  })
  .refine(
    (r) => r.x + r.width <= 100.05 && r.y + r.height <= 100.05,
    "La zona debe quedar dentro de la imagen",
  );
export type TextRegion = z.infer<typeof textRegionSchema>;
export const designSchema = z.object({
  name: z.string().trim().min(3, "Escribe un nombre para el diseño").max(120),
  width: z.number().int().min(1).max(20000),
  height: z.number().int().min(1).max(20000),
  printWidthMm: z.number().positive().max(2000),
  printHeightMm: z.number().positive().max(2000),
  originalPath: z.string().min(1),
  backgroundPath: z.string(),
  fontAssets: z
    .array(
      z.object({ family: z.string().min(1).max(100), path: z.string().min(1) }),
    )
    .max(12),
  regions: z.array(textRegionSchema).max(80),
});
export type DesignTemplate = z.infer<typeof designSchema> & {
  id: string;
  createdBy: string;
  createdAt?: { seconds: number } | null;
  updatedAt?: { seconds: number } | null;
  useCount?: number;
  lastUsedAt?: { seconds: number } | null;
  deleting?: boolean;
};
export interface DesignUsage {
  orderId: string;
  customerName: string;
  code: string;
  usedAt?: { seconds: number; nanoseconds?: number } | null;
}

export function orderDesignValues(order: Order): Record<string, string> {
  const d = order.details;
  const reception = resolveReception(d);
  const [year, month, day] = d.eventDate.split("-");
  const months = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
  ];
  const result: Record<string, string> = {
    graduate: d.graduate,
    father: d.father,
    mother: d.mother,
    school: d.school,
    eventDate:
      day && month && year
        ? `${Number(day)} de ${months[Number(month) - 1]} de ${year}`
        : d.eventDate,
    eventDay: day ? String(Number(day)) : "",
    eventMonth: months[Number(month) - 1] || "",
    eventYear: year || "",
    eventTime: d.eventTime,
    venue: d.venue,
    address: d.address,
    receptionVenue: reception.venue,
    receptionAddress: reception.address,
    city: d.city,
    year: String(d.year),
    customerName: order.customerName,
    phone: order.phone,
    quantity: String(order.confirmedQuantity ?? order.requestedQuantity),
    sponsors: d.sponsors.map((s) => `${s.type}: ${s.name}`).join("\n"),
  };
  for (let i = 0; i < 7; i++) {
    result[`sponsor${i + 1}Type`] = d.sponsors[i]?.type || "";
    result[`sponsor${i + 1}Name`] = d.sponsors[i]?.name || "";
  }
  return result;
}
export function resolveRegionText(region: TextRegion, order: Order): string {
  const values = orderDesignValues(order);
  if (region.field !== "template") return values[region.field] || "";
  return region.textTemplate.replace(
    /\{\{\s*([a-zA-Z0-9]+)\s*\}\}/g,
    (_, field: string) => values[field] ?? `{{${field}}}`,
  );
}
export function newTextRegion(): TextRegion {
  return {
    id: crypto.randomUUID(),
    field: "graduate",
    originalText: "",
    textTemplate: "",
    x: 10,
    y: 40,
    width: 80,
    height: 8,
    fontFamily: "serif",
    fontSize: 36,
    color: "#233648",
    backgroundColor: "#ffffff",
    align: "center",
    fontWeight: 400,
    italic: false,
  };
}
