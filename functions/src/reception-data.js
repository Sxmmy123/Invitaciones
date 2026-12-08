const text = (value) => (typeof value === "string" ? value.trim() : "");
const legacySamePlace = new Set([
  "en el mismo establecimiento",
  "en el mismo lugar",
]);

/** Resolve a reception without copying or changing the stored separate venue. */
export function resolveReception(details) {
  const data =
    details && typeof details === "object" && !Array.isArray(details)
      ? details
      : {};
  if (data.reception !== true)
    return { enabled: false, samePlace: false, venue: "", address: "" };
  const venue = text(data.venue),
    address = text(data.address);
  const receptionVenue = text(data.receptionVenue),
    receptionAddress = text(data.receptionAddress);
  const samePlace =
    data.receptionSamePlace === true ||
    (data.receptionSamePlace === undefined &&
      legacySamePlace.has(receptionVenue.toLowerCase()) &&
      (!receptionAddress || receptionAddress === address));
  return {
    enabled: true,
    samePlace,
    venue: samePlace ? venue : receptionVenue,
    address: samePlace ? address : receptionAddress,
  };
}
