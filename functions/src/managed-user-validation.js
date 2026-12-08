export const PRIMARY_OWNER_EMAIL = String(process.env.PRIMARY_OWNER_EMAIL || "")
  .trim()
  .toLowerCase();

export class ManagedUserError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ManagedUserError";
    this.code = code;
  }
}

export const normalizeEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

function exactKeys(data, keys) {
  return (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.keys(data).length === keys.length &&
    keys.every((key) => Object.hasOwn(data, key))
  );
}

export function validateCreateAdministrator(data) {
  if (
    !exactKeys(data, ["name", "email", "password"]) ||
    typeof data.name !== "string" ||
    /[\u0000-\u001f\u007f]/u.test(data.name)
  )
    throw new ManagedUserError(
      "invalid-argument",
      "Escribe nombre, apellido, correo y contraseña del nuevo administrador.",
    );
  const name = data.name.trim().replace(/\s+/gu, " "),
    email = normalizeEmail(data.email);
  if (name.length < 3 || name.length > 100 || name.split(" ").length < 2)
    throw new ManagedUserError(
      "invalid-argument",
      "Escribe nombre y apellido, de 3 a 100 caracteres.",
    );
  if (
    typeof data.email !== "string" ||
    email.length > 254 ||
    !/^[^\s@\u0000-\u001f\u007f]+@[^\s@.\u0000-\u001f\u007f]+(?:\.[^\s@.\u0000-\u001f\u007f]+)+$/u.test(
      email,
    ) ||
    email.endsWith("@acceso.invita.invalid")
  )
    throw new ManagedUserError(
      "invalid-argument",
      "Usa un correo válido de administrador, distinto del acceso de clientes.",
    );
  if (
    typeof data.password !== "string" ||
    data.password.length < 8 ||
    data.password.length > 128
  )
    throw new ManagedUserError(
      "invalid-argument",
      "La contraseña debe tener entre 8 y 128 caracteres.",
    );
  if (email === PRIMARY_OWNER_EMAIL)
    throw new ManagedUserError(
      "already-exists",
      "El correo del propietario está protegido. No se cambió su contraseña ni su acceso.",
    );
  // The password is transient and must remain exactly as supplied.
  return { name, email, password: data.password };
}

export function validateDeleteManagedUser(data) {
  if (
    !exactKeys(data, ["uid"]) ||
    typeof data.uid !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(data.uid)
  )
    throw new ManagedUserError(
      "invalid-argument",
      "Selecciona un usuario válido para eliminar.",
    );
  return data.uid;
}

export function isOwnerIdentity(...identities) {
  return identities.some(
    (identity) =>
      identity?.role === "owner" ||
      (!!PRIMARY_OWNER_EMAIL &&
        normalizeEmail(identity?.email) === PRIMARY_OWNER_EMAIL),
  );
}
