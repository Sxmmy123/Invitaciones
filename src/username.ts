// Name-only access is deliberately public to anyone who knows the same name.
// These derived Firebase credentials provide a stable cross-device UID, not a secret.
export function normalizeClientName(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ");
}

export async function clientCredentials(value: string) {
  const name = normalizeClientName(value);
  if (name.length < 3 || name.length > 100 || name.split(" ").length < 2)
    throw new Error(
      "Escribe tu nombre y apellido, por ejemplo Samuel Valencia.",
    );
  const canonical = name.toLocaleLowerCase("es");
  const hash = async (text: string) =>
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
      ),
    )
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  return {
    name,
    email: `cliente.${await hash(canonical)}@acceso.invita.invalid`,
    password: await hash(`invita-name-access-v1:${canonical}`),
  };
}
