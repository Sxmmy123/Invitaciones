import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { emptyInvitation } from "../src/model";

const suite = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;
suite("Permisos de pedidos y administradores", () => {
  let env: RulesTestEnvironment;
  const details = {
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
  const order = () => ({
    ownerId: "client-a",
    code: "INV-1234ABCD",
    customerName: details.customerName,
    phone: details.phone,
    details,
    requestedQuantity: 100,
    confirmedQuantity: null,
    unitPriceCents: 0,
    depositCents: 0,
    status: "received",
    adminNotes: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-invita",
      firestore: { rules: readFileSync("firestore.rules", "utf8") },
    });
  });
  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), "admins/owner"), {
        role: "owner",
        email: "owner@example.com",
        name: "Propietario",
      });
      await setDoc(doc(c.firestore(), "users/client-b"), {
        name: "Cliente Dos",
        email: "b@example.com",
      });
    });
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  it("permite crear y leer el pedido propio con sesión anónima", async () => {
    const db = env
      .authenticatedContext("client-a", {
        firebase: { sign_in_provider: "anonymous" },
      })
      .firestore();
    await assertSucceeds(setDoc(doc(db, "orders/one"), order()));
    await assertSucceeds(getDoc(doc(db, "orders/one")));
  });
  it("acepta las siete filas de padrinos del formulario", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    await assertSucceeds(
      setDoc(doc(db, "orders/many"), {
        ...order(),
        details: {
          ...details,
          sponsors: Array.from({ length: 7 }, () => ({
            type: "Graduación",
            name: "Padrino Prueba",
          })),
        },
      }),
    );
  });
  it("bloquea a otro cliente y a visitantes sin sesión", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    await setDoc(doc(db, "orders/one"), order());
    await assertFails(
      getDoc(
        doc(env.authenticatedContext("client-b").firestore(), "orders/one"),
      ),
    );
    await assertFails(
      getDoc(doc(env.unauthenticatedContext().firestore(), "orders/one")),
    );
  });
  it("impide al cliente asignar pagos al crear o editar", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    await assertFails(
      setDoc(doc(db, "orders/forged"), { ...order(), depositCents: 900 }),
    );
    await setDoc(doc(db, "orders/one"), order());
    await assertFails(
      updateDoc(doc(db, "orders/one"), {
        depositCents: 100,
        updatedAt: serverTimestamp(),
      }),
    );
  });
  it("permite al admin confirmar la cantidad y el adelanto", async () => {
    await setDoc(
      doc(env.authenticatedContext("client-a").firestore(), "orders/one"),
      order(),
    );
    const db = env.authenticatedContext("owner").firestore();
    await assertSucceeds(
      updateDoc(doc(db, "orders/one"), {
        confirmedQuantity: 90,
        unitPriceCents: 250,
        depositCents: 10000,
        status: "confirmed",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(db, "orders/one"), {
        depositCents: 99999,
        updatedAt: serverTimestamp(),
      }),
    );
  });
  it("impide cambiar el propietario incluso a un administrador", async () => {
    await setDoc(
      doc(env.authenticatedContext("client-a").firestore(), "orders/one"),
      order(),
    );
    await assertFails(
      updateDoc(
        doc(env.authenticatedContext("owner").firestore(), "orders/one"),
        { ownerId: "client-b", updatedAt: serverTimestamp() },
      ),
    );
  });
  it("bloquea la elevación de privilegios de un cliente", async () => {
    const db = env
      .authenticatedContext("client-a", { email: "a@example.com" })
      .firestore();
    await assertFails(
      setDoc(doc(db, "admins/client-a"), {
        role: "admin",
        name: "Cliente",
        email: "a@example.com",
        createdAt: serverTimestamp(),
        createdBy: "client-a",
      }),
    );
    await assertFails(
      setDoc(doc(db, "users/client-a"), {
        name: "Cliente",
        email: "a@example.com",
        role: "owner",
        createdAt: serverTimestamp(),
      }),
    );
  });
  it("permite a un admin agregar a una cuenta registrada y prohíbe fabricar propietarios", async () => {
    const db = env.authenticatedContext("owner").firestore();
    await assertSucceeds(
      setDoc(doc(db, "admins/client-b"), {
        role: "admin",
        name: "Cliente Dos",
        email: "b@example.com",
        createdAt: serverTimestamp(),
        createdBy: "owner",
      }),
    );
    await assertFails(updateDoc(doc(db, "admins/client-b"), { role: "owner" }));
  });
  it("rechaza padrinos malformados y texto excesivo", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    await assertFails(
      setDoc(doc(db, "orders/bad"), {
        ...order(),
        details: {
          ...details,
          sponsors: [{ type: "Torta", name: "Ana", unexpected: true }],
        },
      }),
    );
    await assertFails(
      setDoc(doc(db, "orders/bad"), {
        ...order(),
        details: { ...details, notes: "x".repeat(1501) },
      }),
    );
  });
});
