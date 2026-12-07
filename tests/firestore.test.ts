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
  collection,
  getDoc,
  getDocs,
  setDoc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { emptyInvitation } from "../src/model";

const suite = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;
suite("Permisos de pedidos y administradores", () => {
  let env: RulesTestEnvironment;
  const clientEmail = `cliente.${"a".repeat(64)}@acceso.invita.invalid`;
  const newClientEmail = `cliente.${"b".repeat(64)}@acceso.invita.invalid`;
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
  const clientEdit = (revision = 1) => {
    const changed = {
      ...details,
      school: "Colegio Actualizado",
      quantity: 120,
    };
    return {
      details: changed,
      customerName: changed.customerName,
      phone: changed.phone,
      requestedQuantity: changed.quantity,
      updatedAt: serverTimestamp(),
      clientRevision: revision,
      clientEditedAt: serverTimestamp(),
    };
  };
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
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(c.firestore(), "users/client-a"), {
        name: details.customerName,
        email: clientEmail,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      });
    });
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  it("permite crear y leer el pedido propio después del registro de cliente", async () => {
    const db = env
      .authenticatedContext("client-a", {
        email: clientEmail,
        firebase: { sign_in_provider: "password" },
      })
      .firestore();
    await assertSucceeds(setDoc(doc(db, "orders/one"), order()));
    await assertSucceeds(getDoc(doc(db, "orders/one")));
  });
  it("exige un perfil de cliente con nombre y apellido antes de enviar", async () => {
    const db = env
      .authenticatedContext("new-client", {
        email: newClientEmail,
        firebase: { sign_in_provider: "password" },
      })
      .firestore();
    const newOrder = { ...order(), ownerId: "new-client" };
    await assertFails(setDoc(doc(db, "orders/new"), newOrder));
    for (const name of ["Samuel", "S", " ", "x".repeat(101) + " Valencia"]) {
      await assertFails(
        setDoc(doc(db, "users/new-client"), {
          name,
          email: newClientEmail,
          kind: "client",
          enabled: true,
          createdAt: serverTimestamp(),
        }),
      );
    }
    await assertFails(
      setDoc(doc(db, "users/new-client"), {
        name: "Samuel Valencia",
        email: "suplantado@example.com",
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      setDoc(doc(db, "users/new-client"), {
        name: "Samuel Valencia",
        email: newClientEmail,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(setDoc(doc(db, "orders/new"), newOrder));
  });
  it("permite registrar cuentas del equipo con correo real y conserva el formato anterior", async () => {
    const db = env
      .authenticatedContext("email-client", {
        email: "cliente@example.com",
        firebase: { sign_in_provider: "password" },
      })
      .firestore();
    const profile = {
      name: "Cliente Registrado",
      email: "cliente@example.com",
      createdAt: serverTimestamp(),
    };
    await assertFails(
      setDoc(doc(db, "users/email-client"), { ...profile, email: "" }),
    );
    await assertFails(
      setDoc(doc(db, "users/email-client"), {
        ...profile,
        email: "otra@example.com",
      }),
    );
    await assertSucceeds(setDoc(doc(db, "users/email-client"), profile));
    const teamDb = env
      .authenticatedContext("team", { email: "equipo@example.com" })
      .firestore();
    await assertSucceeds(
      setDoc(doc(teamDb, "users/team"), {
        ...profile,
        email: "equipo@example.com",
        kind: "team",
        enabled: true,
      }),
    );
  });
  it("impide crear cuentas anónimas o disfrazar un alias de cliente como miembro del equipo", async () => {
    const anonymous = env
      .authenticatedContext("anonymous", {
        firebase: { sign_in_provider: "anonymous" },
      })
      .firestore();
    await assertFails(
      setDoc(doc(anonymous, "users/anonymous"), {
        name: "Cliente Anónimo",
        email: "",
        createdAt: serverTimestamp(),
      }),
    );
    const db = env
      .authenticatedContext("new-client", { email: newClientEmail })
      .firestore();
    const profile = {
      name: "Samuel Valencia",
      email: newClientEmail,
      createdAt: serverTimestamp(),
    };
    await assertFails(setDoc(doc(db, "users/new-client"), profile));
    await assertFails(
      setDoc(doc(db, "users/new-client"), {
        ...profile,
        kind: "team",
        enabled: true,
      }),
    );
    await assertFails(
      setDoc(doc(db, "users/new-client"), {
        ...profile,
        kind: "client",
        enabled: false,
      }),
    );
    const malformed = env
      .authenticatedContext("malformed", {
        email: "cliente.invalid@acceso.invita.invalid",
      })
      .firestore();
    await assertFails(
      setDoc(doc(malformed, "users/malformed"), {
        ...profile,
        email: "cliente.invalid@acceso.invita.invalid",
        kind: "client",
        enabled: true,
      }),
    );
  });
  it("mantiene la identidad registrada y no permite consultar otros perfiles", async () => {
    const db = env
      .authenticatedContext("client-a", {
        email: clientEmail,
        firebase: { sign_in_provider: "password" },
      })
      .firestore();
    const profile = doc(db, "users/client-a");
    await assertSucceeds(getDoc(profile));
    await assertSucceeds(updateDoc(profile, { name: details.customerName }));
    await assertFails(updateDoc(profile, { name: "Otra Identidad" }));
    await assertFails(updateDoc(profile, { email: "otro@example.com" }));
    await assertFails(updateDoc(profile, { createdAt: serverTimestamp() }));
    await assertFails(getDoc(doc(db, "users/client-b")));
    await assertFails(getDocs(collection(db, "users")));
  });
  it("acepta las siete filas de padrinos del formulario", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const sponsors = Array.from({ length: 7 }, () => ({
      type: "Graduación",
      name: "Padrino Prueba",
    }));
    await assertSucceeds(
      setDoc(doc(db, "orders/many"), {
        ...order(),
        details: {
          ...details,
          sponsors,
        },
      }),
    );
    await assertSucceeds(
      updateDoc(doc(db, "orders/many"), {
        ...clientEdit(),
        details: { ...clientEdit().details, sponsors },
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
  it("impide promover clientes incluso si un perfil con alias fuese marcado como equipo", async () => {
    const db = env.authenticatedContext("owner").firestore();
    await assertFails(
      setDoc(doc(db, "admins/client-a"), {
        role: "admin",
        name: details.customerName,
        email: clientEmail,
        createdAt: serverTimestamp(),
        createdBy: "owner",
      }),
    );
    await env.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), "users/client-a"), {
        kind: "team",
      });
    });
    await assertFails(
      setDoc(doc(db, "admins/client-a"), {
        role: "admin",
        name: details.customerName,
        email: clientEmail,
        createdAt: serverTimestamp(),
        createdBy: "owner",
      }),
    );
  });
  it("permite al admin deshabilitar clientes sin que puedan reactivarse ni acceder a pedidos", async () => {
    const db = env
      .authenticatedContext("client-a", { email: clientEmail })
      .firestore();
    const owner = env.authenticatedContext("owner").firestore();
    await assertSucceeds(setDoc(doc(db, "orders/one"), order()));
    await assertFails(updateDoc(doc(db, "users/client-a"), { enabled: false }));
    await assertSucceeds(
      updateDoc(doc(owner, "users/client-a"), { enabled: false }),
    );
    await assertFails(updateDoc(doc(db, "users/client-a"), { enabled: true }));
    await assertFails(getDoc(doc(db, "orders/one")));
    await assertFails(setDoc(doc(db, "orders/another"), order()));
    await assertFails(updateDoc(doc(db, "orders/one"), clientEdit()));
    await assertSucceeds(getDoc(doc(owner, "orders/one")));
    await assertFails(
      updateDoc(doc(owner, "users/client-a"), { name: "Otra Identidad" }),
    );
    await assertFails(
      updateDoc(doc(owner, "users/client-b"), { enabled: false }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "users/client-a"), { enabled: true }),
    );
    await assertSucceeds(getDoc(doc(db, "orders/one")));
  });
  it("conserva el envío de administradores existentes que no tienen perfil de cliente", async () => {
    const owner = env.authenticatedContext("owner").firestore();
    await assertSucceeds(
      setDoc(doc(owner, "orders/admin-order"), {
        ...order(),
        ownerId: "owner",
      }),
    );
  });
  it("comparte los pedidos enviados con todos los administradores", async () => {
    const owner = env.authenticatedContext("owner").firestore();
    await assertSucceeds(
      setDoc(doc(owner, "admins/client-b"), {
        role: "admin",
        name: "Cliente Dos",
        email: "b@example.com",
        createdAt: serverTimestamp(),
        createdBy: "owner",
      }),
    );
    await setDoc(
      doc(env.authenticatedContext("client-a").firestore(), "orders/shared"),
      order(),
    );
    const secondAdmin = env
      .authenticatedContext("client-b", { email: "b@example.com" })
      .firestore();
    await assertSucceeds(getDoc(doc(owner, "orders/shared")));
    await assertSucceeds(getDoc(doc(secondAdmin, "orders/shared")));
    const allOrders = await assertSucceeds(
      getDocs(collection(secondAdmin, "orders")),
    );
    expect(allOrders.docs.map((item) => item.id)).toContain("shared");
  });
  it("permite al cliente corregir sus datos y conserva los importes administrados", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const ref = doc(db, "orders/one");
    await setDoc(ref, order());
    await assertSucceeds(updateDoc(ref, clientEdit()));
    const saved = (await getDoc(ref)).data()!;
    expect(saved.details.school).toBe("Colegio Actualizado");
    expect(saved.requestedQuantity).toBe(120);
    expect(saved.clientRevision).toBe(1);
    expect(saved.depositCents).toBe(0);
    expect(saved.confirmedQuantity).toBeNull();
    await assertSucceeds(updateDoc(ref, clientEdit(2)));
    await assertSucceeds(
      updateDoc(
        doc(env.authenticatedContext("owner").firestore(), "orders/one"),
        {
          confirmedQuantity: 110,
          unitPriceCents: 250,
          depositCents: 5000,
          status: "confirmed",
          updatedAt: serverTimestamp(),
        },
      ),
    );
    expect((await getDoc(ref)).data()!.clientRevision).toBe(2);
  });
  it("rechaza correcciones ajenas, datos inválidos o revisiones y pagos manipulados", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const ref = doc(db, "orders/one");
    await setDoc(ref, order());
    await assertFails(
      updateDoc(
        doc(env.authenticatedContext("client-b").firestore(), "orders/one"),
        clientEdit(),
      ),
    );
    await assertFails(
      updateDoc(
        doc(env.authenticatedContext("owner").firestore(), "orders/one"),
        clientEdit(),
      ),
    );
    await assertFails(updateDoc(ref, clientEdit(0)));
    await assertFails(updateDoc(ref, clientEdit(2)));
    await assertFails(
      updateDoc(ref, { ...clientEdit(), requestedQuantity: 999 }),
    );
    await assertFails(updateDoc(ref, { ...clientEdit(), depositCents: 100 }));
    await assertFails(updateDoc(ref, { ...clientEdit(), status: "confirmed" }));
    await assertFails(updateDoc(ref, { ...clientEdit(), ownerId: "client-b" }));
    await assertFails(
      updateDoc(ref, { ...clientEdit(), clientEditedAt: new Date(0) }),
    );
    await assertFails(
      updateDoc(ref, {
        ...clientEdit(),
        details: { ...clientEdit().details, graduate: "" },
      }),
    );
    await assertSucceeds(updateDoc(ref, clientEdit()));
  });
  it("informa la revisión a cada admin y mantiene separados sus recibos de lectura", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const owner = env.authenticatedContext("owner").firestore();
    await setDoc(doc(owner, "admins/client-b"), {
      role: "admin",
      name: "Cliente Dos",
      email: "b@example.com",
      createdAt: serverTimestamp(),
      createdBy: "owner",
    });
    const secondAdmin = env.authenticatedContext("client-b").firestore();
    await setDoc(doc(db, "orders/one"), order());
    await updateDoc(doc(db, "orders/one"), clientEdit());
    expect(
      (await getDoc(doc(owner, "orders/one"))).data()!.clientRevision,
    ).toBe(1);
    expect(
      (await getDoc(doc(secondAdmin, "orders/one"))).data()!.clientRevision,
    ).toBe(1);
    const receipt = { revision: 1, readAt: serverTimestamp() };
    await assertSucceeds(
      setDoc(doc(owner, "admins/owner/editReceipts/one"), receipt),
    );
    await assertSucceeds(
      setDoc(doc(secondAdmin, "admins/client-b/editReceipts/one"), receipt),
    );
    await assertSucceeds(
      getDocs(collection(owner, "admins/owner/editReceipts")),
    );
    await assertSucceeds(
      getDoc(doc(secondAdmin, "admins/client-b/editReceipts/one")),
    );
    await assertFails(
      getDoc(doc(secondAdmin, "admins/owner/editReceipts/one")),
    );
    await assertFails(
      setDoc(doc(secondAdmin, "admins/owner/editReceipts/one"), receipt),
    );
    await assertFails(getDoc(doc(db, "admins/owner/editReceipts/one")));
    await assertFails(
      setDoc(doc(db, "admins/client-a/editReceipts/one"), receipt),
    );
    await assertFails(
      setDoc(doc(owner, "admins/owner/editReceipts/one"), {
        ...receipt,
        revision: 0,
      }),
    );
    await assertFails(
      setDoc(doc(owner, "admins/owner/editReceipts/one"), {
        ...receipt,
        unexpected: true,
      }),
    );
    await assertFails(
      setDoc(doc(owner, "admins/owner/editReceipts/one"), {
        ...receipt,
        readAt: new Date(0),
      }),
    );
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
    for (const sponsors of [
      [null],
      [{ type: ["Torta"], name: "Ana" }],
      [{ type: "Torta", name: 123 }],
      [{ type: "x".repeat(61), name: "Ana" }],
      [{ type: "Torta", name: "x".repeat(161) }],
    ]) {
      await assertFails(
        setDoc(doc(db, "orders/bad"), {
          ...order(),
          details: { ...details, sponsors },
        }),
      );
    }
    await assertFails(
      setDoc(doc(db, "orders/bad"), {
        ...order(),
        details: { ...details, notes: "x".repeat(1501) },
      }),
    );
  });
});
