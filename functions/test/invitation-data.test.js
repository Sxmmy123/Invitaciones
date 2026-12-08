import test from "node:test";
import assert from "node:assert/strict";
import { missingInvitationFields } from "../src/invitation-data.js";

const complete = () => ({
  customerName: "Cliente Prueba",
  phone: "+591 70012345",
  graduate: "Graduada Prueba",
  father: "",
  mother: "",
  school: "Colegio Prueba",
  eventDate: "2028-02-29",
  eventTime: "23:59",
  venue: "Teatro",
  address: "Av. Central 123",
  reception: false,
  receptionVenue: "",
  receptionAddress: "",
  sponsors: [],
  city: "La Paz",
  year: 2026,
  quantity: 100,
  notes: "",
});
const fields = (data) =>
  missingInvitationFields(data).map((item) => item.field);
test("complete invitations need no parents, reception or sponsors", () => {
  assert.deepEqual(missingInvitationFields(complete()), []);
});
test("real calendar dates and 24 hour times are required", () => {
  for (const eventDate of [
    "2027-02-29",
    "2100-02-29",
    "2026-04-31",
    "0000-01-01",
    "2026-13-01",
    "2026-1-01",
  ])
    assert.deepEqual(fields({ ...complete(), eventDate }), ["eventDate"]);
  for (const eventTime of ["24:00", "12:60", "7:30", "17-30", ""])
    assert.deepEqual(fields({ ...complete(), eventTime }), ["eventTime"]);
});
test("blank pending locations are returned instead of invented placeholders", () => {
  assert.deepEqual(
    fields({
      ...complete(),
      address: " ",
      city: "",
      reception: true,
      receptionVenue: "Salón",
      receptionAddress: "",
    }),
    ["address", "city", "receptionAddress"],
  );
});
test("present sponsor rows must have both valid fields and at most seven rows", () => {
  assert.deepEqual(
    fields({
      ...complete(),
      sponsors: [
        { type: "", name: "Ana" },
        { type: "Torta", name: "" },
      ],
    }),
    ["sponsors.0.type", "sponsors.1.name"],
  );
  assert.deepEqual(
    fields({
      ...complete(),
      sponsors: Array.from({ length: 8 }, () => ({
        type: "Torta",
        name: "Ana",
      })),
    }),
    ["sponsors"],
  );
});
test("invalid numeric ranges and phones cannot appear complete", () => {
  for (const phone of ["123456", "1234567890123456", "abc70012345"])
    assert.deepEqual(fields({ ...complete(), phone }), ["phone"]);
  assert.deepEqual(fields({ ...complete(), quantity: 0, year: 2101 }), [
    "year",
    "quantity",
  ]);
  assert.deepEqual(fields({ ...complete(), quantity: 1.5, year: "2026" }), [
    "year",
    "quantity",
  ]);
});
test("missing, wrongly typed and excessive required text is reported safely", () => {
  assert.ok(missingInvitationFields(null).length >= 11);
  assert.deepEqual(
    fields({ ...complete(), graduate: false, school: "x".repeat(161) }),
    ["graduate", "school"],
  );
});
