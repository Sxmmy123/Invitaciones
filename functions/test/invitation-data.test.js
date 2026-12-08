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

test("same-place reception requires the general venue but accepts an unknown general address", () => {
  const data = { ...complete(), reception: true, receptionSamePlace: true };
  assert.deepEqual(missingInvitationFields(data), []);
  assert.deepEqual(fields({ ...data, venue: "", address: "" }), ["venue"]);
  assert.deepEqual(
    missingInvitationFields({
      ...data,
      eventDate: "",
      eventTime: "",
      venue: "",
      address: "A",
    }).map(({ label }) => label),
    ["Fecha", "Hora", "Lugar", "Dirección"],
  );
});

test("disabled reception ignores retained locations, while other-place mode requires its venue", () => {
  assert.deepEqual(
    missingInvitationFields({
      ...complete(),
      reception: false,
      receptionSamePlace: false,
    }),
    [],
  );
  assert.deepEqual(
    fields({ ...complete(), reception: true, receptionSamePlace: false }),
    ["receptionVenue"],
  );
  assert.deepEqual(
    fields({ ...complete(), reception: true, receptionSamePlace: "true" }),
    ["receptionSamePlace", "receptionVenue"],
  );
});

test("legacy same-place text is accepted safely but differing reception addresses remain explicit", () => {
  assert.deepEqual(
    missingInvitationFields({
      ...complete(),
      reception: true,
      receptionVenue: "En el mismo establecimiento",
    }),
    [],
  );
  assert.deepEqual(
    missingInvitationFields({
      ...complete(),
      reception: true,
      receptionVenue: "En el mismo lugar",
      receptionAddress: "Calle Flores 9",
    }),
    [],
  );
  assert.deepEqual(
    fields({ ...complete(), reception: true, receptionVenue: "Salón Jardín" }),
    [],
  );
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
test("blank optional addresses do not conceal a required city", () => {
  assert.deepEqual(
    fields({
      ...complete(),
      address: " ",
      city: "",
      reception: true,
      receptionVenue: "Salón",
      receptionAddress: "",
    }),
    ["city"],
  );
});

test("optional addresses remain strings and validate written length without weakening required venues", () => {
  const data = {
    ...complete(),
    reception: true,
    receptionSamePlace: false,
    receptionVenue: "Salón Jardín",
    address: "",
    receptionAddress: "",
  };
  assert.deepEqual(missingInvitationFields(data), []);
  assert.deepEqual(
    missingInvitationFields({ ...data, address: "  ", receptionAddress: "  " }),
    [],
  );
  assert.deepEqual(
    missingInvitationFields({ ...data, address: "abc", receptionAddress: "A" }),
    [],
  );
  assert.deepEqual(
    missingInvitationFields({
      ...data,
      address: "a".repeat(300),
      receptionAddress: "b".repeat(300),
    }),
    [],
  );
  for (const address of [null, undefined, 123, "A", "AB", "x".repeat(301)])
    assert.deepEqual(fields({ ...data, address }), ["address"]);
  for (const receptionAddress of [null, undefined, 123, "x".repeat(301)])
    assert.deepEqual(fields({ ...data, receptionAddress }), [
      "receptionAddress",
    ]);
  assert.deepEqual(fields({ ...data, venue: "", receptionVenue: "" }), [
    "venue",
    "receptionVenue",
  ]);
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
