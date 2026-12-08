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
  writeBatch,
  runTransaction,
  deleteDoc,
} from "firebase/firestore";
import { deliveryDateValid, emptyInvitation } from "../src/model";

describe("Fecha de entrega", () => {
  it("acepta vacío o fechas reales y comprueba años bisiestos", () => {
    for (const value of [
      "",
      "2026-12-24",
      "2028-02-29",
      "2000-02-29",
      "0001-01-01",
    ]) {
      expect(deliveryDateValid(value)).toBe(true);
    }
    for (const value of [
      "2027-02-29",
      "2100-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-01",
      "2026-12-00",
      "0000-01-01",
      "24/12/2026",
      "2026-1-01",
    ]) {
      expect(deliveryDateValid(value)).toBe(false);
    }
  });
});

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
  const design = (id = "design-one") => ({
    name: "Graduación elegante",
    width: 2400,
    height: 3600,
    printWidthMm: 148,
    printHeightMm: 210.5,
    originalPath: `designs/${id}/images/original.png`,
    backgroundPath: "",
    fontAssets: [
      { family: "Manrope", path: `designs/${id}/fonts/manrope.woff2` },
    ],
    regions: [],
    createdBy: "owner",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const artwork = (orderId = "art-order") => ({
    orderId,
    path: `orders/${orderId}/artwork/final-one.png`,
    designId: "design-one",
    designName: "Graduación elegante",
    clientRevision: 0,
    confirmedQuantity: 100,
    printWidthMm: 148,
    printHeightMm: 210.5,
    createdBy: "owner",
    createdAt: serverTimestamp(),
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
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(c.firestore(), "users/client-a"), {
        name: details.customerName,
        email: clientEmail,
        phone: details.phone,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      });
    });
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  it("los tokens anteriores de una cuenta eliminada no recrean el perfil ni recuperan pedidos", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "orders/retained-order"), order());
      await setDoc(doc(db, "managedUserDeletions/client-a"), {
        status: "completed",
      });
      await deleteDoc(doc(db, "users/client-a"));
    });
    const db = env
      .authenticatedContext("client-a", { email: clientEmail })
      .firestore();
    await assertFails(getDoc(doc(db, "orders/retained-order")));
    await assertFails(
      setDoc(doc(db, "users/client-a"), {
        name: details.customerName,
        email: clientEmail,
        phone: details.phone,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(setDoc(doc(db, "orders/new-order"), order()));
  });
  it("el registro de eliminación es privado y no se puede cambiar desde el navegador", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "managedUserDeletions/client-a"), {
        status: "pending",
      });
    });
    for (const uid of ["owner", "client-a"]) {
      const db = env.authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "managedUserDeletions/client-a")));
      await assertFails(deleteDoc(doc(db, "managedUserDeletions/client-a")));
      await assertFails(
        setDoc(doc(db, "managedUserDeletions/another"), {
          status: "completed",
        }),
      );
    }
  });
  it("una membresía antigua no autoriza al administrador que tiene eliminación pendiente", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "managedUserDeletions/owner"), {
        status: "pending",
      });
    });
    const db = env.authenticatedContext("owner").firestore();
    await assertFails(getDocs(collection(db, "orders")));
    await assertFails(getDocs(collection(db, "users")));
  });
  it("no promueve cuentas deshabilitadas, en eliminación ni previamente eliminadas", async () => {
    const db = env.authenticatedContext("owner").firestore();
    for (const [uid, changes] of [
      ["disabled-team", { enabled: false }],
      ["deleting-team", { deleting: true }],
      ["deleted-team", {}],
    ] as const) {
      const email = uid + "@example.com";
      await env.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), "users", uid), {
          name: "Equipo Prueba",
          email,
          kind: "team",
          enabled: true,
          ...changes,
        });
        if (uid === "deleted-team")
          await setDoc(doc(context.firestore(), "managedUserDeletions", uid), {
            status: "completed",
          });
      });
      await assertFails(
        setDoc(doc(db, "admins", uid), {
          name: "Equipo Prueba",
          email,
          role: "admin",
          createdBy: "owner",
          createdAt: serverTimestamp(),
        }),
      );
    }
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
  it("permite comprobar solo el pedido inicial propio cuando todavía no existe", async () => {
    const db = env
      .authenticatedContext("client-a", { email: clientEmail })
      .firestore();
    const missing = await assertSucceeds(
      getDoc(doc(db, "orders/cliente-client-a")),
    );
    expect(missing.exists()).toBe(false);
    await assertFails(getDoc(doc(db, "orders/cliente-client-b")));
    await assertFails(getDoc(doc(db, "orders/random-missing")));
    await updateDoc(
      doc(env.authenticatedContext("owner").firestore(), "users/client-a"),
      { enabled: false },
    );
    await assertFails(getDoc(doc(db, "orders/cliente-client-a")));
  });
  it("crea un único pedido inicial cuando dos dispositivos lo envían simultáneamente", async () => {
    const db = env
      .authenticatedContext("client-a", { email: clientEmail })
      .firestore();
    const ref = doc(db, "orders/cliente-client-a");
    const phone = "+591 (700) 12-345";
    let reads = 0;
    let release!: () => void;
    const bothDevicesRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    const send = () =>
      runTransaction(db, async (transaction) => {
        const existing = await transaction.get(ref);
        if (existing.exists()) throw new Error("already-exists");
        reads += 1;
        if (reads === 2) release();
        await bothDevicesRead;
        transaction.set(ref, {
          ...order(),
          phone,
          details: { ...details, phone },
        });
        transaction.update(doc(db, "users/client-a"), { phone });
        return ref.id;
      });
    const results = await Promise.allSettled([send(), send()]);
    expect(results.map((result) => result.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const rejected = results.find(
      (result) => result.status === "rejected",
    ) as PromiseRejectedResult;
    expect(rejected.reason.message).toBe("already-exists");
    const orders = await getDocs(
      collection(env.authenticatedContext("owner").firestore(), "orders"),
    );
    expect(orders.docs.map((item) => item.id)).toEqual(["cliente-client-a"]);
    const saved = orders.docs[0].data();
    expect(saved.ownerId).toBe("client-a");
    expect(saved.phone).toBe(phone);
    expect(saved.createdAt.seconds).toBeGreaterThan(0);
    expect(saved.createdAt.isEqual(saved.updatedAt)).toBe(true);
    expect((await getDoc(doc(db, "users/client-a"))).data()!.phone).toBe(phone);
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
          phone: details.phone,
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
        phone: details.phone,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      setDoc(doc(db, "users/new-client"), {
        name: "Samuel Valencia",
        email: newClientEmail,
        phone: details.phone,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(setDoc(doc(db, "orders/new"), newOrder));
  });
  it("exige un celular válido al registrar clientes", async () => {
    const db = env
      .authenticatedContext("new-client", { email: newClientEmail })
      .firestore();
    const profile = {
      name: "Samuel Valencia",
      email: newClientEmail,
      kind: "client",
      enabled: true,
      createdAt: serverTimestamp(),
    };
    await assertFails(setDoc(doc(db, "users/new-client"), profile));
    for (const phone of [
      null,
      70012345,
      "",
      "123456",
      "-------",
      "1".repeat(16),
      "1".repeat(25),
      "700abc55",
    ]) {
      await assertFails(
        setDoc(doc(db, "users/new-client"), { ...profile, phone }),
      );
    }
    await assertSucceeds(
      setDoc(doc(db, "users/new-client"), {
        ...profile,
        phone: "+591 (700) 12-345",
      }),
    );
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
      phone: details.phone,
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
  it("permite actualizar solo el celular propio y mantiene la identidad y los permisos", async () => {
    const db = env
      .authenticatedContext("client-a", { email: clientEmail })
      .firestore();
    const ref = doc(db, "users/client-a");
    await assertSucceeds(updateDoc(ref, { phone: "+591 70012346" }));
    expect((await getDoc(ref)).data()!.phone).toBe("+591 70012346");
    for (const phone of [
      null,
      70012345,
      "123",
      "-------",
      "1".repeat(16),
      "1".repeat(25),
      "700abc55",
    ]) {
      await assertFails(updateDoc(ref, { phone }));
    }
    for (const change of [
      { name: "Otra Persona" },
      { email: "otra@example.com" },
      { kind: "team" },
      { enabled: false },
      { createdAt: serverTimestamp() },
      { unexpected: true },
    ]) {
      await assertFails(updateDoc(ref, { phone: "70012347", ...change }));
    }
    await assertFails(
      updateDoc(doc(db, "users/client-b"), { phone: "70012347" }),
    );
  });
  it("conserva clientes antiguos sin celular y permite completar su referencia", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users/legacy-client"), {
        name: "Cliente Anterior",
        email: newClientEmail,
        kind: "client",
        enabled: true,
        createdAt: serverTimestamp(),
      });
    });
    const db = env
      .authenticatedContext("legacy-client", { email: newClientEmail })
      .firestore();
    await assertSucceeds(
      setDoc(doc(db, "orders/legacy"), {
        ...order(),
        ownerId: "legacy-client",
      }),
    );
    await assertSucceeds(getDoc(doc(db, "orders/legacy")));
    await assertSucceeds(
      updateDoc(doc(db, "users/legacy-client"), { phone: "70012345" }),
    );
    expect((await getDoc(doc(db, "users/legacy-client"))).data()!.phone).toBe(
      "70012345",
    );
  });
  it("guarda y corrige siete padrinos junto con el celular del perfil en una operación atómica", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const sponsors = Array.from({ length: 7 }, () => ({
      type: "Graduación",
      name: "Padrino Prueba",
    }));
    const phone = "+591 (700) 12-345";
    const batch = writeBatch(db);
    batch.set(doc(db, "orders/many"), {
      ...order(),
      phone,
      details: { ...details, sponsors, phone },
    });
    batch.update(doc(db, "users/client-a"), { phone });
    await assertSucceeds(batch.commit());
    expect((await getDoc(doc(db, "users/client-a"))).data()!.phone).toBe(phone);

    const revisedPhone = "70112345";
    const editBatch = writeBatch(db);
    editBatch.update(doc(db, "orders/many"), {
      ...clientEdit(),
      phone: revisedPhone,
      details: { ...clientEdit().details, sponsors, phone: revisedPhone },
    });
    editBatch.update(doc(db, "users/client-a"), { phone: revisedPhone });
    await assertSucceeds(editBatch.commit());
    expect((await getDoc(doc(db, "users/client-a"))).data()!.phone).toBe(
      revisedPhone,
    );
  });
  it("valida entre siete y quince dígitos del celular al crear y corregir pedidos", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const ref = doc(db, "orders/phone");
    const phone = "+591 (700) 12-345";
    await assertSucceeds(
      setDoc(ref, {
        ...order(),
        phone,
        details: { ...details, phone },
      }),
    );
    for (const invalidPhone of ["-------", "1".repeat(16), "+591 12-3"]) {
      await assertFails(
        setDoc(doc(db, "orders/bad-phone"), {
          ...order(),
          phone: invalidPhone,
          details: { ...details, phone: invalidPhone },
        }),
      );
      await assertFails(
        updateDoc(ref, {
          ...clientEdit(),
          phone: invalidPhone,
          details: { ...clientEdit().details, phone: invalidPhone },
        }),
      );
    }
    await assertSucceeds(
      updateDoc(ref, {
        ...clientEdit(),
        phone,
        details: { ...clientEdit().details, phone },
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
  it("reserva la fecha de entrega al administrador y rechaza días inexistentes", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    const owner = env.authenticatedContext("owner").firestore();
    await setDoc(doc(client, "orders/delivery"), order());
    const update = {
      confirmedQuantity: 100,
      unitPriceCents: 250,
      depositCents: 5000,
      status: "confirmed",
      updatedAt: serverTimestamp(),
    };
    await assertSucceeds(
      updateDoc(doc(owner, "orders/delivery"), {
        ...update,
        deliveryDate: "2028-02-29",
      }),
    );
    expect(
      (await getDoc(doc(client, "orders/delivery"))).data()!.deliveryDate,
    ).toBe("2028-02-29");
    for (const deliveryDate of [
      "2027-02-29",
      "2100-02-29",
      "2026-04-31",
      "2026-13-01",
      "0000-01-01",
      "24/12/2026",
      20261224,
    ]) {
      await assertFails(
        updateDoc(doc(owner, "orders/delivery"), { ...update, deliveryDate }),
      );
    }
    await assertFails(
      updateDoc(doc(client, "orders/delivery"), {
        ...clientEdit(),
        deliveryDate: "2026-12-24",
      }),
    );
    await assertFails(
      setDoc(doc(client, "orders/forged-delivery"), {
        ...order(),
        deliveryDate: "2026-12-24",
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "orders/delivery"), { ...update, deliveryDate: "" }),
    );
  });
  it("permite gestionar diseños a administradores y los mantiene privados para clientes", async () => {
    const owner = env.authenticatedContext("owner").firestore();
    const client = env.authenticatedContext("client-a").firestore();
    const ref = doc(owner, "designs/design-one");
    await assertSucceeds(setDoc(ref, design()));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(getDocs(collection(owner, "designs")));
    await assertSucceeds(
      updateDoc(ref, {
        backgroundPath: "designs/design-one/images/background.webp",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(getDoc(doc(client, "designs/design-one")));
    await assertFails(getDocs(collection(client, "designs")));
    await assertFails(
      setDoc(doc(client, "designs/design-two"), {
        ...design("design-two"),
        createdBy: "client-a",
      }),
    );
    await assertFails(
      updateDoc(doc(client, "designs/design-one"), {
        name: "Diseño ajeno",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(deleteDoc(doc(client, "designs/design-one")));
    await assertFails(
      getDoc(
        doc(env.unauthenticatedContext().firestore(), "designs/design-one"),
      ),
    );
    await assertSucceeds(deleteDoc(ref));
  });
  it("valida las dimensiones y rutas de diseños y conserva su autoría", async () => {
    const owner = env.authenticatedContext("owner").firestore();
    const ref = doc(owner, "designs/design-one");
    for (const change of [
      { width: 0 },
      { height: 1.5 },
      { width: 20001 },
      { printWidthMm: -1 },
      { originalPath: "designs/another/images/original.png" },
      { backgroundPath: "https://externo.example/background.png" },
      {
        fontAssets: [
          { family: "Manrope", path: "designs/another/fonts/manrope.woff2" },
        ],
      },
      { fontAssets: [null] },
      { fontAssets: [{ family: 123, path: "designs/design-one/fonts/a.ttf" }] },
      { fontAssets: [{ family: "Manrope", path: 123 }] },
      { regions: Array.from({ length: 81 }, () => ({})) },
      {
        fontAssets: Array.from({ length: 13 }, () => ({
          family: "A",
          path: "designs/design-one/fonts/a.ttf",
        })),
      },
      { apiKey: "no-secret-in-docs" },
      { useCount: 1 },
      { deleting: true },
      { createdBy: "client-a" },
    ]) {
      await assertFails(setDoc(ref, { ...design(), ...change }));
    }
    await assertSucceeds(
      setDoc(ref, {
        ...design(),
        regions: Array.from({ length: 80 }, () => ({})),
        fontAssets: Array.from({ length: 12 }, (_, i) => ({
          family: `Fuente ${i}`,
          path: `designs/design-one/fonts/font-${i}.woff2`,
        })),
      }),
    );
    await assertFails(
      updateDoc(ref, { createdBy: "client-a", updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(ref, {
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });
  it("guarda la imagen final privada del pedido y reserva su acceso a administradores", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    const owner = env.authenticatedContext("owner").firestore();
    await setDoc(doc(client, "orders/art-order"), order());
    await setDoc(doc(owner, "designs/design-one"), design());
    await assertSucceeds(getDoc(doc(owner, "orderArtwork/art-order")));
    await assertSucceeds(
      setDoc(doc(owner, "orderArtwork/art-order"), artwork()),
    );
    await assertSucceeds(getDoc(doc(owner, "orderArtwork/art-order")));
    await assertSucceeds(getDocs(collection(owner, "orderArtwork")));
    await assertSucceeds(
      setDoc(doc(owner, "orderArtwork/art-order"), {
        ...artwork(),
        path: "orders/art-order/artwork/final-two.png",
      }),
    );
    await assertFails(getDoc(doc(client, "orderArtwork/art-order")));
    await assertFails(getDocs(collection(client, "orderArtwork")));
    await assertFails(
      setDoc(doc(client, "orderArtwork/art-order"), {
        ...artwork(),
        createdBy: "client-a",
      }),
    );
    await assertFails(
      getDoc(
        doc(env.unauthenticatedContext().firestore(), "orderArtwork/art-order"),
      ),
    );
    await assertFails(deleteDoc(doc(owner, "orderArtwork/art-order")));
  });
  it("rechaza imágenes finales con rutas ajenas o metadatos que ya no coinciden con el pedido", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    const owner = env.authenticatedContext("owner").firestore();
    const ref = doc(owner, "orderArtwork/art-order");
    await setDoc(doc(client, "orders/art-order"), order());
    await setDoc(doc(owner, "designs/design-one"), design());
    for (const change of [
      { orderId: "another-order" },
      { path: "orders/another-order/artwork/final.png" },
      { path: "orders/art-order/artwork/final.jpg" },
      { clientRevision: 1 },
      { confirmedQuantity: 101 },
      { designId: "missing-design" },
      { printWidthMm: 0 },
      { printHeightMm: 2001 },
      { createdBy: "client-a" },
      { createdAt: new Date(0) },
      { unexpected: true },
    ]) {
      await assertFails(setDoc(ref, { ...artwork(), ...change }));
    }
    await assertFails(
      setDoc(
        doc(owner, "orderArtwork/missing-order"),
        artwork("missing-order"),
      ),
    );
    await assertSucceeds(setDoc(ref, artwork()));
    await updateDoc(doc(client, "orders/art-order"), clientEdit());
    await assertFails(setDoc(ref, artwork()));
    await assertSucceeds(
      setDoc(ref, { ...artwork(), clientRevision: 1, confirmedQuantity: 120 }),
    );
    await updateDoc(doc(owner, "orders/art-order"), {
      confirmedQuantity: 90,
      unitPriceCents: 250,
      depositCents: 5000,
      status: "confirmed",
      updatedAt: serverTimestamp(),
    });
    await assertFails(
      setDoc(ref, { ...artwork(), clientRevision: 1, confirmedQuantity: 120 }),
    );
    await assertSucceeds(
      setDoc(ref, { ...artwork(), clientRevision: 1, confirmedQuantity: 90 }),
    );
  });
  it("registra pedidos por diseño, cuenta cada par una vez y protege su historial", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    const owner = env.authenticatedContext("owner").firestore();
    await setDoc(doc(client, "orders/usage-one"), order());
    await setDoc(doc(client, "orders/usage-two"), order());
    const designRef = doc(owner, "designs/design-one");
    await setDoc(designRef, design());
    const version = (await getDoc(designRef)).data()!.updatedAt;
    const useDesign = (orderId: string) =>
      runTransaction(owner, async (transaction) => {
        const currentDesign = await transaction.get(designRef);
        const usageRef = doc(owner, "designUsage/design-one/orders", orderId);
        const previousUsage = await transaction.get(usageRef);
        transaction.set(usageRef, {
          orderId,
          customerName: details.customerName,
          code: "INV-1234ABCD",
          usedAt: serverTimestamp(),
        });
        transaction.update(designRef, {
          ...(previousUsage.exists()
            ? {}
            : { useCount: (currentDesign.data()!.useCount || 0) + 1 }),
          lastUsedAt: serverTimestamp(),
        });
      });
    await assertSucceeds(useDesign("usage-one"));
    await assertSucceeds(useDesign("usage-one"));
    expect((await getDoc(designRef)).data()!.useCount).toBe(1);
    await assertSucceeds(useDesign("usage-two"));
    const usedDesign = (await getDoc(designRef)).data()!;
    expect(usedDesign.useCount).toBe(2);
    expect(usedDesign.updatedAt.isEqual(version)).toBe(true);
    await assertSucceeds(
      getDocs(collection(owner, "designUsage/design-one/orders")),
    );
    await assertFails(
      getDocs(collection(client, "designUsage/design-one/orders")),
    );
    await assertFails(
      getDoc(doc(client, "designUsage/design-one/orders/usage-one")),
    );
    await assertFails(
      setDoc(doc(client, "designUsage/design-one/orders/usage-one"), {
        orderId: "usage-one",
        customerName: details.customerName,
        code: "INV-1234ABCD",
        usedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(owner, "designUsage/design-one/orders/usage-one"), {
        orderId: "usage-one",
        customerName: "Otra Persona",
        code: "INV-1234ABCD",
        usedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(designRef, { useCount: 10, lastUsedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(designRef, {
        name: "Otro nombre",
        useCount: 3,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(designRef, {
        name: "Nombre corregido",
        updatedAt: serverTimestamp(),
      }),
    );
  });
  it("permite marcar un diseño para borrarlo y bloquea su reutilización o reactivación", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    const owner = env.authenticatedContext("owner").firestore();
    const ref = doc(owner, "designs/design-one");
    await setDoc(ref, design());
    await setDoc(doc(client, "orders/art-order"), order());
    await assertFails(
      updateDoc(doc(client, "designs/design-one"), { deleting: true }),
    );
    await assertSucceeds(updateDoc(ref, { deleting: true }));
    await assertFails(updateDoc(ref, { deleting: false }));
    await assertFails(
      updateDoc(ref, { name: "Nuevo nombre", updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(ref, { useCount: 1, lastUsedAt: serverTimestamp() }),
    );
    await assertFails(setDoc(doc(owner, "orderArtwork/art-order"), artwork()));
    await assertFails(
      setDoc(doc(owner, "designUsage/design-one/orders/art-order"), {
        orderId: "art-order",
        customerName: details.customerName,
        code: "INV-1234ABCD",
        usedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(deleteDoc(ref));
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
        doc(env.unauthenticatedContext().firestore(), "orders/one"),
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
  it("permite al administrador corregir datos con ubicaciones pendientes sin cambiar dueño ni pagos", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    await setDoc(doc(client, "orders/admin-edit"), order());
    const admin = env.authenticatedContext("owner").firestore();
    const ref = doc(admin, "orders/admin-edit");
    await updateDoc(ref, {
      confirmedQuantity: 80,
      unitPriceCents: 250,
      depositCents: 5000,
      status: "confirmed",
      updatedAt: serverTimestamp(),
    });
    const changed = {
      ...clientEdit().details,
      address: "",
      city: "",
      reception: true,
      receptionSamePlace: false,
      receptionVenue: "Salón de recepción",
      receptionAddress: "",
      sponsors: Array.from({ length: 7 }, () => ({
        type: "Torta",
        name: "Padrino Prueba",
      })),
    };
    await assertSucceeds(updateDoc(ref, { ...clientEdit(), details: changed }));
    const saved = (await getDoc(ref)).data()!;
    expect(saved.details.address).toBe("");
    expect(saved.details.city).toBe("");
    expect(saved.details.receptionAddress).toBe("");
    expect(saved.ownerId).toBe("client-a");
    expect(saved.confirmedQuantity).toBe(80);
    expect(saved.unitPriceCents).toBe(250);
    expect(saved.depositCents).toBe(5000);
    expect(saved.status).toBe("confirmed");
    expect(saved.clientRevision).toBe(1);
    await assertFails(
      updateDoc(doc(client, "orders/admin-edit"), {
        ...clientEdit(2),
        details: changed,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(client, "orders/admin-edit"), clientEdit(2)),
    );
  });
  it("exige revisión consecutiva y separa las correcciones admin de identidad, estado y finanzas", async () => {
    await setDoc(
      doc(
        env.authenticatedContext("client-a").firestore(),
        "orders/admin-edit",
      ),
      order(),
    );
    const ref = doc(
      env.authenticatedContext("owner").firestore(),
      "orders/admin-edit",
    );
    for (const changes of [
      clientEdit(0),
      clientEdit(2),
      { ...clientEdit(), ownerId: "owner" },
      { ...clientEdit(), code: "INV-8765ABCD" },
      { ...clientEdit(), confirmedQuantity: 120 },
      { ...clientEdit(), depositCents: 100 },
      { ...clientEdit(), status: "confirmed" },
      { ...clientEdit(), clientEditedAt: new Date(0) },
      { ...clientEdit(), requestedQuantity: 999 },
    ])
      await assertFails(updateDoc(ref, changes));
    await assertSucceeds(updateDoc(ref, clientEdit()));
    await assertFails(updateDoc(ref, clientEdit()));
    await assertSucceeds(updateDoc(ref, clientEdit(2)));
  });
  it("valida fechas reales, horas y los otros datos al corregir como admin", async () => {
    await setDoc(
      doc(
        env.authenticatedContext("client-a").firestore(),
        "orders/admin-edit",
      ),
      order(),
    );
    const ref = doc(
      env.authenticatedContext("owner").firestore(),
      "orders/admin-edit",
    );
    for (const invalid of [
      { eventDate: "2027-02-29" },
      { eventDate: "2026-04-31" },
      { eventTime: "24:00" },
      { eventTime: "18:60" },
      { graduate: "" },
      { phone: "123" },
      { quantity: 0 },
      { address: "x" },
      { city: "x" },
      {
        reception: true,
        receptionSamePlace: false,
        receptionVenue: "",
        receptionAddress: "",
      },
      { sponsors: [{ type: "Torta", name: "" }] },
    ]) {
      const revised = { ...clientEdit().details, ...invalid };
      await assertFails(
        updateDoc(ref, {
          ...clientEdit(),
          details: revised,
          phone: revised.phone,
          requestedQuantity: revised.quantity,
        }),
      );
    }
    const leap = {
      ...clientEdit().details,
      eventDate: "2028-02-29",
      eventTime: "00:00",
    };
    await assertSucceeds(updateDoc(ref, { ...clientEdit(), details: leap }));
  });
  it("impide que clientes creen pedidos con pendientes o fechas y horas inválidas", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    for (const invalid of [
      { address: "x" },
      { city: "" },
      {
        reception: true,
        receptionSamePlace: false,
        receptionVenue: "",
        receptionAddress: "",
      },
      { eventDate: "2027-02-29" },
      { eventTime: "24:00" },
    ])
      await assertFails(
        setDoc(doc(db, "orders/invalid-pending"), {
          ...order(),
          details: { ...details, ...invalid },
        }),
      );
  });
  it("permite enviar y corregir pedidos sin direcciones en todos los modos de recepción", async () => {
    const client = env.authenticatedContext("client-a").firestore();
    const admin = env.authenticatedContext("owner").firestore();
    for (const [index, mode] of [
      { reception: false, receptionSamePlace: true, receptionVenue: "" },
      { reception: true, receptionSamePlace: true, receptionVenue: "" },
      {
        reception: true,
        receptionSamePlace: false,
        receptionVenue: "Otro salón",
      },
    ].entries()) {
      const location = { ...mode, address: "", receptionAddress: "" };
      const path = "orders/optional-address-" + index;
      await assertSucceeds(
        setDoc(doc(client, path), {
          ...order(),
          details: { ...details, ...location },
        }),
      );
      await assertSucceeds(
        updateDoc(doc(client, path), {
          ...clientEdit(),
          details: { ...clientEdit().details, ...location },
        }),
      );
      await assertSucceeds(
        updateDoc(doc(admin, path), {
          ...clientEdit(2),
          details: {
            ...clientEdit().details,
            ...location,
            sponsors: Array.from({ length: 7 }, () => ({
              type: "Graduación",
              name: "Padrino Prueba",
            })),
          },
        }),
      );
      const saved = (await getDoc(doc(client, path))).data()!;
      expect(saved.details.address).toBe("");
      expect(saved.details.receptionAddress).toBe("");
      expect(saved.clientRevision).toBe(2);
    }
  });
  it("acepta recepción opcional o en el mismo lugar sin pedir ubicación duplicada", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    for (const reception of [false, true]) {
      await assertSucceeds(
        setDoc(doc(db, "orders/same-place-" + reception), {
          ...order(),
          details: {
            ...details,
            reception,
            receptionSamePlace: true,
            receptionVenue: "",
            receptionAddress: "",
          },
        }),
      );
    }
    await assertFails(
      setDoc(doc(db, "orders/missing-main-location"), {
        ...order(),
        details: {
          ...details,
          reception: true,
          receptionSamePlace: true,
          venue: "",
        },
      }),
    );
  });
  it("requiere ubicación para otra recepción y valida el indicador booleano", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    for (const receptionSamePlace of ["true", 1, null])
      await assertFails(
        setDoc(doc(db, "orders/invalid-reception-mode"), {
          ...order(),
          details: { ...details, receptionSamePlace },
        }),
      );
    const other = {
      ...details,
      reception: true,
      receptionSamePlace: false,
      receptionVenue: "Otro salón",
      receptionAddress: "Calle Dos 123",
      sponsors: Array.from({ length: 7 }, () => ({
        type: "Torta",
        name: "Padrino Prueba",
      })),
    };
    await assertSucceeds(
      setDoc(doc(db, "orders/other-place"), { ...order(), details: other }),
    );
    for (const invalid of [
      { receptionVenue: "" },
      { address: "x" },
      { receptionAddress: "x".repeat(301) },
    ])
      await assertFails(
        setDoc(doc(db, "orders/other-place-invalid"), {
          ...order(),
          details: { ...other, ...invalid },
        }),
      );
  });
  it("conserva recepciones antiguas sin exigir direcciones", async () => {
    const db = env.authenticatedContext("client-a").firestore();
    const legacy = {
      ...details,
      reception: true,
      receptionVenue: "En el mismo establecimiento",
      receptionAddress: "",
    };
    delete legacy.receptionSamePlace;
    for (const [index, receptionVenue] of [
      "En el mismo establecimiento",
      "EN EL MISMO LUGAR",
    ].entries())
      await assertSucceeds(
        setDoc(doc(db, "orders/legacy-same-" + index), {
          ...order(),
          details: { ...legacy, receptionVenue },
        }),
      );
    await assertSucceeds(
      setDoc(doc(db, "orders/legacy-other-missing"), {
        ...order(),
        details: { ...legacy, receptionVenue: "Salón diferente" },
      }),
    );
    await assertSucceeds(
      setDoc(doc(db, "orders/explicit-other-missing"), {
        ...order(),
        details: { ...legacy, receptionSamePlace: false },
      }),
    );
  });
  it("reserva las generaciones al backend y permite leerlas solo a administradores", async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "orderGenerations/generated-one"), {
        orderId: "one",
        status: "ready",
        createdBy: "owner",
      });
    });
    const admin = env.authenticatedContext("owner").firestore();
    const client = env.authenticatedContext("client-a").firestore();
    await assertSucceeds(getDoc(doc(admin, "orderGenerations/generated-one")));
    await assertSucceeds(getDocs(collection(admin, "orderGenerations")));
    await assertFails(getDoc(doc(client, "orderGenerations/generated-one")));
    await assertFails(getDocs(collection(client, "orderGenerations")));
    await assertFails(
      getDoc(
        doc(
          env.unauthenticatedContext().firestore(),
          "orderGenerations/generated-one",
        ),
      ),
    );
    await assertFails(
      setDoc(doc(admin, "orderGenerations/new-one"), { status: "ready" }),
    );
    await assertFails(
      updateDoc(doc(admin, "orderGenerations/generated-one"), {
        status: "ready",
      }),
    );
    await assertFails(deleteDoc(doc(admin, "orderGenerations/generated-one")));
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
