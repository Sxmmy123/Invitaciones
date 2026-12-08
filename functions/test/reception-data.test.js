import test from "node:test";
import assert from "node:assert/strict";
import { resolveReception } from "../src/reception-data.js";

const general = {
  reception: true,
  venue: "Teatro Central",
  address: "Av. Central 123",
};

test("same place always resolves live general fields and never overwrites retained other-place data", () => {
  const details = {
    ...general,
    receptionSamePlace: true,
    receptionVenue: "Salón Jardín",
    receptionAddress: "Calle Flores 9",
  };
  const previous = structuredClone(details);
  assert.deepEqual(resolveReception(Object.freeze(details)), {
    enabled: true,
    samePlace: true,
    venue: general.venue,
    address: general.address,
  });
  assert.deepEqual(details, previous);
  assert.deepEqual(
    resolveReception({
      ...details,
      venue: "Nuevo Teatro",
      address: "Nueva Avenida 456",
    }),
    {
      enabled: true,
      samePlace: true,
      venue: "Nuevo Teatro",
      address: "Nueva Avenida 456",
    },
  );
  assert.deepEqual(
    resolveReception({ ...details, receptionSamePlace: false }),
    {
      enabled: true,
      samePlace: false,
      venue: "Salón Jardín",
      address: "Calle Flores 9",
    },
  );
});

test("disabled reception produces no effective location without deleting retained mode or location", () => {
  const details = {
    ...general,
    reception: false,
    receptionSamePlace: true,
    receptionVenue: "Salón guardado",
    receptionAddress: "Otra dirección",
  };
  const previous = structuredClone(details);
  assert.deepEqual(resolveReception(Object.freeze(details)), {
    enabled: false,
    samePlace: false,
    venue: "",
    address: "",
  });
  assert.deepEqual(details, previous);
});

test("missing flag preserves explicit legacy other-place values even when they happen to equal the general venue", () => {
  for (const receptionVenue of [
    "Salón Jardín",
    general.venue,
    "Recepción en el mismo lugar",
    "En el mismo lugar del acto",
    "En el mismo local",
  ])
    assert.deepEqual(
      resolveReception({
        ...general,
        receptionVenue,
        receptionAddress: "Calle Flores 9",
      }),
      {
        enabled: true,
        samePlace: false,
        venue: receptionVenue,
        address: "Calle Flores 9",
      },
    );
  assert.equal(
    resolveReception({
      ...general,
      receptionVenue: general.venue,
      receptionAddress: general.address,
    }).samePlace,
    false,
  );
});

test("only exact legacy same-place phrases with no conflicting address are inferred, without migration", () => {
  for (const receptionVenue of [
    "En el mismo establecimiento",
    "En el mismo lugar",
    " EN EL MISMO LUGAR ",
  ])
    for (const receptionAddress of [
      "",
      "  ",
      general.address,
      ` ${general.address} `,
    ]) {
      const details = { ...general, receptionVenue, receptionAddress };
      assert.deepEqual(resolveReception(details), {
        enabled: true,
        samePlace: true,
        venue: general.venue,
        address: general.address,
      });
      assert.equal(Object.hasOwn(details, "receptionSamePlace"), false);
    }
});

test("a conflicting legacy address or explicit false mode is never silently changed to the general venue", () => {
  assert.deepEqual(
    resolveReception({
      ...general,
      receptionVenue: "En el mismo establecimiento",
      receptionAddress: "Otra dirección 777",
    }),
    {
      enabled: true,
      samePlace: false,
      venue: "En el mismo establecimiento",
      address: "Otra dirección 777",
    },
  );
  assert.equal(
    resolveReception({
      ...general,
      receptionSamePlace: false,
      receptionVenue: "En el mismo lugar",
      receptionAddress: "",
    }).samePlace,
    false,
  );
});

test("missing and malformed inputs never crash or treat truthy non-booleans as enabled/same-place", () => {
  for (const value of [
    null,
    undefined,
    false,
    "yes",
    [],
    { reception: "true" },
  ])
    assert.deepEqual(resolveReception(value), {
      enabled: false,
      samePlace: false,
      venue: "",
      address: "",
    });
  assert.deepEqual(
    resolveReception({
      reception: true,
      receptionSamePlace: true,
      venue: null,
      address: 123,
    }),
    { enabled: true, samePlace: true, venue: "", address: "" },
  );
  assert.deepEqual(
    resolveReception({
      ...general,
      receptionSamePlace: "true",
      receptionVenue: "En el mismo lugar",
    }),
    {
      enabled: true,
      samePlace: false,
      venue: "En el mismo lugar",
      address: "",
    },
  );
});
