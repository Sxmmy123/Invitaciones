import { resolveReception } from "./reception-data.js";

const text = (value, min, max) =>
  typeof value === "string" &&
  value.trim().length >= min &&
  value.trim().length <= max;
const optionalText = (value, min, max) =>
  typeof value === "string" &&
  (value.trim().length === 0 || text(value, min, max));

function realDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
  );
}

/** Required or invalid invitation fields, without Firebase or browser dependencies. */
export function missingInvitationFields(details) {
  const data = details && typeof details === "object" ? details : {};
  const missing = [];
  const check = (field, label, valid) => {
    if (!valid) missing.push({ field, label });
  };
  check(
    "customerName",
    "Nombre y apellido del cliente",
    text(data.customerName, 3, 100),
  );
  const phone = typeof data.phone === "string" ? data.phone.trim() : "";
  const digits = (phone.match(/\d/g) || []).length;
  check(
    "phone",
    "Celular",
    text(phone, 7, 24) &&
      /^[+\d\s()-]+$/.test(phone) &&
      digits >= 7 &&
      digits <= 15,
  );
  check(
    "graduate",
    "Nombre del graduado o graduada",
    text(data.graduate, 3, 160),
  );
  check("school", "Unidad educativa", text(data.school, 2, 160));
  check("eventDate", "Fecha", realDate(data.eventDate));
  check(
    "eventTime",
    "Hora",
    typeof data.eventTime === "string" &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(data.eventTime),
  );
  check("venue", "Lugar", text(data.venue, 2, 160));
  check("address", "Dirección", optionalText(data.address, 3, 300));
  check("city", "Ciudad", text(data.city, 2, 100));
  check(
    "year",
    "Promoción / año",
    Number.isInteger(data.year) && data.year >= 2020 && data.year <= 2100,
  );
  check(
    "quantity",
    "Cantidad de invitaciones",
    Number.isInteger(data.quantity) &&
      data.quantity >= 1 &&
      data.quantity <= 10000,
  );
  check("reception", "Recepción", typeof data.reception === "boolean");
  if (data.receptionSamePlace !== undefined)
    check(
      "receptionSamePlace",
      "Lugar de la recepción",
      typeof data.receptionSamePlace === "boolean",
    );
  const reception = resolveReception(data);
  if (reception.enabled && !reception.samePlace) {
    check(
      "receptionVenue",
      "Lugar de la recepción",
      text(data.receptionVenue, 1, 160),
    );
    check(
      "receptionAddress",
      "Dirección de la recepción",
      optionalText(data.receptionAddress, 1, 300),
    );
  }
  if (!Array.isArray(data.sponsors) || data.sponsors.length > 7) {
    check("sponsors", "Padrinos (máximo 7)", false);
  } else {
    data.sponsors.forEach((sponsor, index) => {
      check(
        `sponsors.${index}.type`,
        `Tipo del padrino ${index + 1}`,
        text(sponsor?.type, 1, 60),
      );
      check(
        `sponsors.${index}.name`,
        `Nombre del padrino ${index + 1}`,
        text(sponsor?.name, 3, 160),
      );
    });
  }
  return missing;
}
