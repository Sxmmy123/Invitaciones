import { describe, expect, it } from "vitest";
import { clientCredentials } from "../src/username";

describe("Acceso del cliente por nombre", () => {
  it("conserva la misma identidad con mayúsculas y espacios distintos", async () => {
    const first = await clientCredentials(" Samuel   Valencia ");
    const next = await clientCredentials("samuel valencia");
    expect(first.email).toBe(next.email);
    expect(first.password).toBe(next.password);
    expect(first.name).toBe("Samuel Valencia");
    expect(first.email).toMatch(
      /^cliente\.[a-f0-9]{64}@acceso\.invita\.invalid$/,
    );
  });
  it("no mezcla nombres diferentes ni secuencias Unicode equivalentes", async () => {
    const first = await clientCredentials("María Pérez");
    expect((await clientCredentials("Mari\u0301a Pe\u0301rez")).email).toBe(
      first.email,
    );
    expect((await clientCredentials("María Flores")).email).not.toBe(
      first.email,
    );
  });
  it("exige nombre y apellido", async () => {
    await expect(clientCredentials("Samuel")).rejects.toThrow(
      "nombre y apellido",
    );
  });
});
