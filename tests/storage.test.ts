import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, setDoc } from "firebase/firestore";
import {
  deleteObject,
  getMetadata,
  listAll,
  ref,
  uploadBytes,
} from "firebase/storage";

const suite =
  process.env.FIRESTORE_EMULATOR_HOST &&
  process.env.FIREBASE_STORAGE_EMULATOR_HOST
    ? describe
    : describe.skip;
suite("Archivos privados de diseños", () => {
  let env: RulesTestEnvironment;
  const imagePath = "designs/design-one/images/background.png";
  const bytes = new Uint8Array([137, 80, 78, 71]);
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-invita",
      firestore: { rules: readFileSync("firestore.rules", "utf8") },
      storage: { rules: readFileSync("storage.rules", "utf8") },
    });
  });
  beforeEach(async () => {
    await env.clearFirestore();
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "admins/owner"), { role: "owner" });
      await setDoc(doc(context.firestore(), "users/client"), {
        name: "Cliente Prueba",
        kind: "client",
        enabled: true,
      });
    });
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  it("sólo permite leer alternativas al administrador y prohíbe escritura desde el navegador", async () => {
    const path = "orders/order-one/alternatives/generation-one/alternativa-1.png";
    await env.withSecurityRulesDisabled(async (context) => {
      await uploadBytes(ref(context.storage(), path), bytes, { contentType: "image/png" });
    });
    const owner = env.authenticatedContext("owner").storage();
    await assertSucceeds(getMetadata(ref(owner, path)));
    await assertFails(getMetadata(ref(env.authenticatedContext("client").storage(), path)));
    await assertFails(getMetadata(ref(env.unauthenticatedContext().storage(), path)));
    await assertFails(uploadBytes(ref(owner, path), bytes, { contentType: "image/png" }));
    await assertFails(deleteObject(ref(owner, path)));
  });
  it("solo permite al equipo subir, consultar y borrar imágenes", async () => {
    const owner = env.authenticatedContext("owner").storage();
    await assertSucceeds(
      uploadBytes(ref(owner, imagePath), bytes, { contentType: "image/png" }),
    );
    await assertSucceeds(getMetadata(ref(owner, imagePath)));
    const client = env.authenticatedContext("client").storage();
    await assertFails(getMetadata(ref(client, imagePath)));
    await assertFails(
      uploadBytes(ref(client, imagePath), bytes, { contentType: "image/png" }),
    );
    await assertFails(deleteObject(ref(client, imagePath)));
    await assertFails(
      getMetadata(ref(env.unauthenticatedContext().storage(), imagePath)),
    );
    await assertSucceeds(deleteObject(ref(owner, imagePath)));
  });
  it("limita imágenes a formatos aprobados y veinte megabytes", async () => {
    const owner = env.authenticatedContext("owner").storage();
    for (const [file, contentType] of [
      ["one.jpg", "image/jpeg"],
      ["two.webp", "image/webp"],
    ]) {
      await assertSucceeds(
        uploadBytes(ref(owner, `designs/design-one/images/${file}`), bytes, {
          contentType,
        }),
      );
    }
    await assertFails(
      uploadBytes(ref(owner, "designs/design-one/images/script.svg"), bytes, {
        contentType: "image/svg+xml",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, imagePath), bytes, { contentType: "text/html" }),
    );
    await assertFails(
      uploadBytes(ref(owner, imagePath), new Uint8Array(20 * 1024 * 1024 + 1), {
        contentType: "image/png",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, "public/background.png"), bytes, {
        contentType: "image/png",
      }),
    );
  });
  it("admite fuentes conocidas hasta cinco megabytes y protege su descarga", async () => {
    const owner = env.authenticatedContext("owner").storage();
    for (const [ext, contentType] of [
      ["woff", "font/woff"],
      ["woff2", "font/woff2"],
      ["ttf", "font/ttf"],
      ["otf", "font/otf"],
    ]) {
      await assertSucceeds(
        uploadBytes(ref(owner, `designs/design-one/fonts/font.${ext}`), bytes, {
          contentType,
        }),
      );
    }
    const fontPath = "designs/design-one/fonts/font.woff2";
    await assertSucceeds(getMetadata(ref(owner, fontPath)));
    await assertFails(
      getMetadata(ref(env.authenticatedContext("client").storage(), fontPath)),
    );
    await assertFails(
      uploadBytes(ref(owner, fontPath), bytes, {
        contentType: "application/javascript",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, fontPath), new Uint8Array(5 * 1024 * 1024 + 1), {
        contentType: "font/woff2",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, "designs/design-one/fonts/font.exe"), bytes, {
        contentType: "font/woff2",
      }),
    );
  });
  it("mantiene la imagen final del pedido privada e inmutable y acepta solo PNG de hasta veinte megabytes", async () => {
    const owner = env.authenticatedContext("owner").storage();
    const client = env.authenticatedContext("client").storage();
    const path = "orders/order-one/artwork/final-one.png";
    await assertSucceeds(
      uploadBytes(ref(owner, path), bytes, { contentType: "image/png" }),
    );
    await assertSucceeds(getMetadata(ref(owner, path)));
    await assertFails(getMetadata(ref(client, path)));
    await assertFails(
      getMetadata(ref(env.unauthenticatedContext().storage(), path)),
    );
    await assertFails(
      uploadBytes(ref(client, "orders/order-one/artwork/client.png"), bytes, {
        contentType: "image/png",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, path), bytes, { contentType: "image/png" }),
    );
    await assertFails(deleteObject(ref(owner, path)));
    await assertFails(
      uploadBytes(ref(owner, "orders/order-one/artwork/final-two.jpg"), bytes, {
        contentType: "image/jpeg",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, "orders/order-one/artwork/final-two.png"), bytes, {
        contentType: "image/jpeg",
      }),
    );
    await assertFails(
      uploadBytes(
        ref(owner, "orders/order-one/artwork/too-large.png"),
        new Uint8Array(20 * 1024 * 1024 + 1),
        { contentType: "image/png" },
      ),
    );
  });
  it("permite listar archivos al equipo y detiene nuevas cargas mientras se elimina un diseño", async () => {
    const ownerContext = env.authenticatedContext("owner");
    const owner = ownerContext.storage();
    const imageFolder = "designs/design-one/images";
    const fontFolder = "designs/design-one/fonts";
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "designs/design-one"), {
        deleting: false,
      });
    });
    await assertSucceeds(
      uploadBytes(ref(owner, imagePath), bytes, { contentType: "image/png" }),
    );
    await assertSucceeds(
      uploadBytes(ref(owner, `${fontFolder}/font.woff2`), bytes, {
        contentType: "font/woff2",
      }),
    );
    await assertSucceeds(listAll(ref(owner, imageFolder)));
    await assertSucceeds(listAll(ref(owner, fontFolder)));
    await assertFails(
      listAll(ref(env.authenticatedContext("client").storage(), imageFolder)),
    );
    await assertSucceeds(
      setDoc(doc(ownerContext.firestore(), "designs/design-one"), {
        deleting: true,
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, `${imageFolder}/new.png`), bytes, {
        contentType: "image/png",
      }),
    );
    await assertFails(
      uploadBytes(ref(owner, imagePath), bytes, { contentType: "image/png" }),
    );
    await assertFails(
      uploadBytes(ref(owner, `${fontFolder}/new.woff2`), bytes, {
        contentType: "font/woff2",
      }),
    );
    await assertSucceeds(listAll(ref(owner, imageFolder)));
    await assertSucceeds(deleteObject(ref(owner, imagePath)));
    await assertSucceeds(deleteObject(ref(owner, `${fontFolder}/font.woff2`)));
  });
});
