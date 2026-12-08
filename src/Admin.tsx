import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Download,
  Eye,
  EyeOff,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserRoundX,
  Users,
} from "lucide-react";
import QRCode from "qrcode";
import { useSession, useToast } from "./context";
import {
  errorMessage,
  grantAdmin,
  setClientEnabled,
  watchAdmins,
  watchUsers,
} from "./services";
import { createAdministrator, deleteManagedUser } from "./account-services";
import { publicUrl, type Admin, type Profile } from "./model";
import { Brand, Empty, Loading, Sheet } from "./ui";

function isTeamAccount(profile: Profile) {
  return (
    profile.kind !== "client" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email || "") &&
    !profile.email.toLowerCase().endsWith("@acceso.invita.invalid")
  );
}
type UserOperation = { uid: string; epoch: number };

export function UserManagement() {
  const { admin, loading, user, roleLoading } = useSession();
  const toast = useToast();
  const [users, setUsers] = useState<Profile[]>([]);
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [candidate, setCandidate] = useState<Profile | null>(null);
  const [disableCandidate, setDisableCandidate] = useState<Profile | null>(
    null,
  );
  const [deleteCandidate, setDeleteCandidate] = useState<Profile | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [busy, setBusy] = useState(false);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [adminsLoaded, setAdminsLoaded] = useState(false);
  const [rolesReady, setRolesReady] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const [createError, setCreateError] = useState("");
  const mounted = useRef(true);
  const epoch = useRef(0);
  const mutation = useRef(false);
  const activeUid = useRef(admin?.uid);
  activeUid.current = admin?.uid;

  function clearPasswords() {
    setNewPassword("");
    setConfirmation("");
    setPasswordVisible(false);
    setConfirmationVisible(false);
  }
  function resetCreation() {
    setNewName("");
    setNewEmail("");
    clearPasswords();
    setCreateError("");
  }
  function currentOperation(operation: UserOperation) {
    return (
      mounted.current &&
      activeUid.current === operation.uid &&
      epoch.current === operation.epoch
    );
  }
  function beginMutation(): UserOperation | null {
    if (mutation.current || !admin || !rolesReady) return null;
    mutation.current = true;
    setBusy(true);
    return { uid: admin.uid, epoch: epoch.current };
  }
  function finishMutation(operation: UserOperation) {
    if (!currentOperation(operation)) return;
    mutation.current = false;
    setBusy(false);
  }
  function canDelete(profile: Profile) {
    if (
      !admin ||
      !rolesReady ||
      profile.uid === user?.uid ||
      profile.uid === admin.uid
    )
      return false;
    const role = admins.find((member) => member.uid === profile.uid);
    return role?.role !== "owner" && (!role || admin.role === "owner");
  }
  function closeCreate() {
    if (mutation.current) return;
    setOpen(false);
    resetCreation();
  }
  function showCreate() {
    if (mutation.current || !rolesReady) return;
    setCandidate(null);
    setDisableCandidate(null);
    setDeleteCandidate(null);
    setDeleteError("");
    resetCreation();
    setOpen(true);
  }
  function showPromotion(profile: Profile) {
    if (mutation.current || !rolesReady || profile.deleting) return;
    setOpen(false);
    resetCreation();
    setDisableCandidate(null);
    setDeleteCandidate(null);
    setCandidate(profile);
  }
  function showDisable(profile: Profile) {
    if (mutation.current || !rolesReady || profile.deleting) return;
    setOpen(false);
    resetCreation();
    setCandidate(null);
    setDeleteCandidate(null);
    setDisableCandidate(profile);
  }
  function showDelete(profile: Profile) {
    if (mutation.current || !canDelete(profile)) return;
    setOpen(false);
    resetCreation();
    setCandidate(null);
    setDisableCandidate(null);
    setDeleteError("");
    setDeleteCandidate(profile);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      epoch.current++;
      mutation.current = false;
    };
  }, []);
  useEffect(() => {
    epoch.current++;
    mutation.current = false;
    setBusy(false);
    setUsers([]);
    setAdmins([]);
    setUsersLoaded(false);
    setAdminsLoaded(false);
    setRolesReady(false);
    setError("");
    setOpen(false);
    setCandidate(null);
    setDisableCandidate(null);
    setDeleteCandidate(null);
    setDeleteError("");
    resetCreation();
    if (!admin?.uid) return;
    const uid = admin.uid;
    let active = true;
    const fail = (failure: Error) => {
      if (active && activeUid.current === uid) setError(errorMessage(failure));
    };
    const stopUsers = watchUsers(
      (next) => {
        if (!active || activeUid.current !== uid) return;
        setUsers(next);
        setUsersLoaded(true);
      },
      (failure) => {
        fail(failure);
        if (active) setUsersLoaded(true);
      },
    );
    const stopAdmins = watchAdmins(
      (next) => {
        if (!active || activeUid.current !== uid) return;
        setAdmins(next);
        setAdminsLoaded(true);
        setRolesReady(true);
      },
      (failure) => {
        fail(failure);
        if (active) {
          setAdminsLoaded(true);
          setRolesReady(false);
        }
      },
    );
    return () => {
      active = false;
      stopUsers();
      stopAdmins();
    };
  }, [admin?.uid]);

  async function createNewAdministrator(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.current) return;
    setCreateError("");
    const name = newName.trim().replace(/\s+/gu, " ");
    const email = newEmail.trim().toLowerCase();
    let validation = "";
    if (name.length < 3 || name.length > 100 || !/\S+\s+\S+/u.test(name))
      validation = "Escribe el nombre y apellido del administrador.";
    else if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) ||
      email.endsWith("@acceso.invita.invalid")
    )
      validation = "Escribe un correo válido del administrador.";
    else if (newPassword.length < 8 || newPassword.length > 128)
      validation = "La contraseña debe tener entre 8 y 128 caracteres.";
    else if (confirmation !== newPassword)
      validation = "Las contraseñas no coinciden. Vuelve a escribirlas.";
    if (validation) {
      setCreateError(validation);
      clearPasswords();
      return;
    }
    const operation = beginMutation();
    if (!operation) return;
    try {
      const created = await createAdministrator({
        name,
        email,
        password: newPassword,
      });
      if (!currentOperation(operation)) return;
      setOpen(false);
      resetCreation();
      toast("Administrador creado: " + created.name + ".");
    } catch (failure) {
      if (currentOperation(operation)) setCreateError(errorMessage(failure));
    } finally {
      if (currentOperation(operation)) clearPasswords();
      finishMutation(operation);
    }
  }
  async function promote() {
    if (!candidate || !isTeamAccount(candidate) || candidate.deleting) return;
    const latest = users.find((profile) => profile.uid === candidate.uid);
    if (
      !latest ||
      latest.deleting ||
      admins.some((member) => member.uid === candidate.uid)
    )
      return;
    const operation = beginMutation();
    if (!operation) return;
    try {
      await grantAdmin(latest);
      if (!currentOperation(operation)) return;
      toast("Acceso de administrador habilitado para " + latest.name + ".");
      setCandidate(null);
    } catch (failure) {
      if (currentOperation(operation)) toast(errorMessage(failure));
    } finally {
      finishMutation(operation);
    }
  }
  async function changeClientAccess(profile: Profile, enabled: boolean) {
    if (profile.kind !== "client" || profile.deleting) return;
    const latest = users.find((item) => item.uid === profile.uid);
    if (!latest || latest.deleting) return;
    const operation = beginMutation();
    if (!operation) return;
    try {
      await setClientEnabled(latest, enabled);
      if (!currentOperation(operation)) return;
      toast(
        "Acceso " +
          (enabled ? "habilitado" : "deshabilitado") +
          " para " +
          latest.name +
          ".",
      );
      setDisableCandidate(null);
    } catch (failure) {
      if (currentOperation(operation)) toast(errorMessage(failure));
    } finally {
      finishMutation(operation);
    }
  }
  async function removeUser() {
    if (!deleteCandidate) return;
    const target =
      users.find((profile) => profile.uid === deleteCandidate.uid) ||
      deleteCandidate;
    if (!canDelete(target)) {
      setDeleteError("No tienes permiso para eliminar esta cuenta.");
      return;
    }
    const operation = beginMutation();
    if (!operation) return;
    setDeleteError("");
    try {
      await deleteManagedUser(target.uid);
      if (!currentOperation(operation)) return;
      setDeleteCandidate(null);
      toast(
        "Cuenta eliminada. Los pedidos de " + target.name + " se conservaron.",
      );
    } catch (failure) {
      if (currentOperation(operation)) setDeleteError(errorMessage(failure));
    } finally {
      finishMutation(operation);
    }
  }

  if (loading || roleLoading) return <Loading />;
  if (!admin)
    return (
      <Navigate to={user ? "/admin/sin-acceso" : "/admin/ingresar"} replace />
    );
  const filtered = users.filter((profile) =>
    (
      profile.name +
      " " +
      (isTeamAccount(profile) ? profile.email || "" : profile.phone || "")
    )
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="page-top page-heading">
        <div>
          <span className="eyebrow">
            PERSONAS QUE HACEN POSIBLE CADA MOMENTO
          </span>
          <h1>Usuarios y equipo.</h1>
          <p className="page-description">
            Gestiona el acceso de tus clientes y agrega administradores al
            equipo.
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={showCreate}
          disabled={busy || !rolesReady}
        >
          <UserPlus size={17} /> Agregar administrador
        </button>
      </div>
      <div className="stats-grid two">
        <div className="stat-card">
          <span>
            <Users size={18} /> Cuentas registradas
          </span>
          <strong>{users.length}</strong>
          <small>Clientes por nombre y cuentas del equipo</small>
        </div>
        <div className="stat-card">
          <span>
            <ShieldCheck size={18} /> Administradores
          </span>
          <strong>{admins.length}</strong>
          <small>Con acceso al panel de gestión</small>
        </div>
      </div>
      <div className="list-toolbar">
        <h2>Las personas de Invita</h2>
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Buscar usuario"
            placeholder="Nombre, celular o correo"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {!usersLoaded || !adminsLoaded ? (
        <Loading />
      ) : !filtered.length ? (
        <Empty
          icon={Users}
          title="No hay usuarios para mostrar."
          text="Los clientes aparecerán aquí cuando ingresen con su nombre y apellido."
        />
      ) : (
        <div className="users-list">
          {filtered.map((profile) => {
            const role = admins.find((member) => member.uid === profile.uid);
            const client = profile.kind === "client";
            return (
              <div className="user-row" key={profile.uid}>
                <span className="avatar">{profile.name.charAt(0)}</span>
                <div>
                  <strong>{profile.name}</strong>
                  <span>
                    {isTeamAccount(profile) ? (
                      profile.email
                    ) : profile.phone?.trim() ? (
                      <a
                        className="text-link"
                        href={"tel:" + profile.phone.replace(/[^+\d]/g, "")}
                        aria-label={
                          "Llamar a " + profile.name + ": " + profile.phone
                        }
                      >
                        {profile.phone}
                      </a>
                    ) : (
                      "Celular pendiente"
                    )}
                  </span>
                </div>
                <span className={"badge " + (role ? "admin-badge" : "")}>
                  {profile.deleting
                    ? "Eliminación pendiente"
                    : client && profile.enabled === false
                      ? "Deshabilitado"
                      : role?.role === "owner"
                        ? "Propietario"
                        : role
                          ? "Administrador"
                          : client
                            ? "Cliente"
                            : "Equipo por habilitar"}
                </span>
                <div className="user-row-actions">
                  {client && !profile.deleting ? (
                    <button
                      type="button"
                      className="button secondary small"
                      disabled={busy || !rolesReady}
                      aria-label={
                        (profile.enabled === false
                          ? "Habilitar acceso de "
                          : "Deshabilitar acceso de ") + profile.name
                      }
                      onClick={() =>
                        profile.enabled === false
                          ? void changeClientAccess(profile, true)
                          : showDisable(profile)
                      }
                    >
                      {profile.enabled === false ? (
                        <UserCheck size={15} />
                      ) : (
                        <UserRoundX size={15} />
                      )}
                      {profile.enabled === false
                        ? "Habilitar acceso"
                        : "Deshabilitar acceso"}
                    </button>
                  ) : !role && isTeamAccount(profile) && !profile.deleting ? (
                    <button
                      type="button"
                      className="button secondary small"
                      disabled={busy || !rolesReady}
                      onClick={() => showPromotion(profile)}
                    >
                      <ShieldCheck size={15} /> Hacer admin
                    </button>
                  ) : null}
                  {canDelete(profile) && (
                    <button
                      type="button"
                      className="icon-button user-delete-button"
                      disabled={busy || !rolesReady}
                      title={
                        (profile.deleting
                          ? "Reintentar eliminación de "
                          : "Eliminar usuario ") + profile.name
                      }
                      aria-label={
                        (profile.deleting
                          ? "Reintentar eliminación de "
                          : "Eliminar usuario ") + profile.name
                      }
                      onClick={() => showDelete(profile)}
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="field-hint">
        Puedes deshabilitar el acceso de clientes conservando sus pedidos. Solo
        el propietario puede eliminar a otros administradores; ninguna cuenta
        puede eliminarse a sí misma ni eliminar al propietario.
      </p>
      <Sheet
        open={open}
        onOpenChange={(value) => {
          if (!value) closeCreate();
        }}
        title="Agregar administrador"
        description="Crea una cuenta con correo y contraseña para acceder al panel de administración."
      >
        <form
          onSubmit={createNewAdministrator}
          className="stack"
          noValidate
          aria-busy={busy}
          aria-describedby={createError ? "new-admin-error" : undefined}
        >
          <label htmlFor="new-admin-name">
            <span id="new-admin-name-label">Nombre y apellido</span>
            <input
              id="new-admin-name"
              aria-labelledby="new-admin-name-label"
              name="name"
              autoComplete="name"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              minLength={3}
              maxLength={100}
              required
              disabled={busy}
            />
          </label>
          <label htmlFor="new-admin-email">
            <span id="new-admin-email-label">Correo electrónico</span>
            <input
              id="new-admin-email"
              aria-labelledby="new-admin-email-label"
              type="email"
              name="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              maxLength={254}
              required
              disabled={busy}
            />
          </label>
          <label htmlFor="new-admin-password">
            <span id="new-admin-password-label">Contraseña</span>
            <span className="password-input">
              <input
                id="new-admin-password"
                aria-labelledby="new-admin-password-label"
                type={passwordVisible ? "text" : "password"}
                name="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                minLength={8}
                maxLength={128}
                required
                disabled={busy}
                aria-describedby="new-admin-password-hint"
              />
              <button
                type="button"
                className="icon-button"
                disabled={busy}
                aria-label={
                  passwordVisible ? "Ocultar contraseña" : "Mostrar contraseña"
                }
                aria-pressed={passwordVisible}
                onClick={() => setPasswordVisible((visible) => !visible)}
              >
                {passwordVisible ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </span>
            <small id="new-admin-password-hint" className="field-hint">
              Entre 8 y 128 caracteres.
            </small>
          </label>
          <label htmlFor="new-admin-confirmation">
            <span id="new-admin-confirmation-label">Confirmar contraseña</span>
            <span className="password-input">
              <input
                id="new-admin-confirmation"
                aria-labelledby="new-admin-confirmation-label"
                type={confirmationVisible ? "text" : "password"}
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                minLength={8}
                maxLength={128}
                required
                disabled={busy}
              />
              <button
                type="button"
                className="icon-button"
                disabled={busy}
                aria-label={
                  confirmationVisible
                    ? "Ocultar confirmación de contraseña"
                    : "Mostrar confirmación de contraseña"
                }
                aria-pressed={confirmationVisible}
                onClick={() => setConfirmationVisible((visible) => !visible)}
              >
                {confirmationVisible ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </span>
          </label>
          {createError && (
            <p id="new-admin-error" className="error-box" role="alert">
              {createError}
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              className="button secondary"
              onClick={closeCreate}
              disabled={busy}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={busy || !rolesReady}
            >
              {busy ? <span className="spinner" /> : <UserPlus size={17} />}{" "}
              Crear administrador
            </button>
          </div>
        </form>
      </Sheet>
      <Sheet
        open={!!disableCandidate}
        onOpenChange={(value) => {
          if (!value && !mutation.current) setDisableCandidate(null);
        }}
        title="Deshabilitar acceso del cliente"
        description="El cliente no podrá consultar o editar sus pedidos ni enviar nuevos pedidos hasta que vuelvas a habilitar su acceso. Sus pedidos y datos se conservarán."
      >
        <div className="candidate">
          <span className="avatar large">
            {disableCandidate?.name.charAt(0)}
          </span>
          <strong>{disableCandidate?.name}</strong>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => setDisableCandidate(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="button primary"
            disabled={busy || !rolesReady}
            onClick={() =>
              disableCandidate &&
              void changeClientAccess(disableCandidate, false)
            }
          >
            {busy ? <span className="spinner" /> : <UserRoundX size={17} />}{" "}
            Deshabilitar acceso
          </button>
        </div>
      </Sheet>
      <Sheet
        open={!!candidate}
        onOpenChange={(value) => {
          if (!value && !mutation.current) setCandidate(null);
        }}
        title="Dar acceso al equipo"
        description="Esta cuenta podrá revisar todos los pedidos, editar cantidades y pagos y agregar administradores."
      >
        <div className="candidate">
          <span className="avatar large">{candidate?.name.charAt(0)}</span>
          <strong>{candidate?.name}</strong>
          <p>{candidate?.email}</p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => setCandidate(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void promote()}
            disabled={busy || !rolesReady}
          >
            {busy ? <span className="spinner" /> : <ShieldCheck size={17} />}{" "}
            Confirmar acceso
          </button>
        </div>
      </Sheet>
      <Sheet
        open={!!deleteCandidate}
        onOpenChange={(value) => {
          if (!value && !mutation.current) {
            setDeleteCandidate(null);
            setDeleteError("");
          }
        }}
        title={
          deleteCandidate?.deleting
            ? "Reintentar eliminación"
            : "Eliminar usuario"
        }
        description="Se eliminarán su cuenta de acceso y perfil. Sus pedidos se conservarán."
      >
        <div className="candidate">
          <span className="avatar large">
            {deleteCandidate?.name.charAt(0)}
          </span>
          <strong>{deleteCandidate?.name}</strong>
          {deleteCandidate && isTeamAccount(deleteCandidate) && (
            <p>{deleteCandidate.email}</p>
          )}
          {deleteCandidate?.phone && <p>{deleteCandidate.phone}</p>}
        </div>
        <p className="field-hint">
          Esta acción es irreversible. Para volver a ingresar deberá registrarse
          de nuevo.
        </p>
        {deleteError && (
          <p className="error-box" role="alert">
            {deleteError}
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => {
              setDeleteCandidate(null);
              setDeleteError("");
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="button primary"
            disabled={
              busy ||
              !rolesReady ||
              !deleteCandidate ||
              !canDelete(deleteCandidate)
            }
            onClick={() => void removeUser()}
          >
            {busy ? <span className="spinner" /> : <Trash2 size={17} />}{" "}
            {deleteCandidate?.deleting
              ? "Reintentar eliminación"
              : "Eliminar usuario"}
          </button>
        </div>
      </Sheet>
    </>
  );
}
export function QrPage() {
  const { admin, loading, user, roleLoading } = useSession(),
    toast = useToast(),
    [qr, setQr] = useState("");
  useEffect(() => {
    QRCode.toDataURL(publicUrl, {
      width: 900,
      margin: 3,
      errorCorrectionLevel: "M",
      color: { dark: "#39332e", light: "#ffffff" },
    })
      .then(setQr)
      .catch(() =>
        toast("No se pudo generar el QR. Vuelve a abrir esta página."),
      );
  }, []);
  if (loading || roleLoading) return <Loading />;
  if (!admin)
    return (
      <Navigate to={user ? "/admin/sin-acceso" : "/admin/ingresar"} replace />
    );
  async function downloadSvg() {
    try {
      const svg = await QRCode.toString(publicUrl, {
        type: "svg",
        margin: 3,
        errorCorrectionLevel: "M",
      });
      const url = URL.createObjectURL(
        new Blob([svg], { type: "image/svg+xml" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "invita-qr-general.svg";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  return (
    <>
      <div className="page-top">
        <span className="eyebrow">UNA PUERTA A CADA CELEBRACIÓN</span>
        <h1>Un QR. Mil historias.</h1>
        <p className="page-description">
          Imprímelo una vez. Todos tus clientes pueden comenzar desde aquí.
        </p>
      </div>
      <div className="qr-layout">
        <div className="qr-print" id="qr-print">
          <Brand />
          <span className="eyebrow">TU GRAN DÍA EMPIEZA AQUÍ</span>
          <h2>
            Hagamos tu
            <br />
            <em>próxima invitación.</em>
          </h2>
          <div className="qr-frame">
            {qr ? (
              <img
                src={qr}
                width="280"
                height="280"
                alt="QR general para abrir el formulario de invitaciones"
              />
            ) : (
              <Loading />
            )}
          </div>
          <p>Escanea. Completa. Celebra.</p>
          <small>
            Apunta la cámara de tu celular al código
            <br />y cuéntanos los detalles de tu invitación.
          </small>
          <span className="qr-url">sxmmy123.github.io/Invitaciones</span>
        </div>
        <div className="qr-instructions">
          <span className="section-icon">
            <QrCode size={25} />
          </span>
          <h2>Listo para compartir.</h2>
          <p>
            Este código abre el formulario público. Cada persona tendrá su
            propia sesión; el QR no da acceso al panel administrativo.
          </p>
          <div className="stack">
            <button
              disabled={!qr}
              onClick={() => window.print()}
              className="button primary"
            >
              <Printer size={18} />
              Imprimir cartel
            </button>
            <a
              className={"button secondary " + (!qr ? "disabled" : "")}
              href={qr || undefined}
              download="invita-qr-general.png"
            >
              <Download size={18} />
              Descargar PNG
            </a>
            <button className="button secondary" onClick={downloadSvg}>
              <Download size={18} />
              Descargar SVG para imprenta
            </button>
            <button
              className="text-button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(publicUrl);
                  toast("Enlace copiado.");
                } catch {
                  toast("Enlace: " + publicUrl);
                }
              }}
            >
              Copiar enlace del formulario
            </button>
          </div>
          <a
            href={publicUrl}
            target="_blank"
            rel="noreferrer"
            className="text-link"
          >
            Abrir formulario público
          </a>
          <p className="field-hint">
            El PNG tiene 900 × 900 px. Para impresiones grandes, utiliza el SVG.
          </p>
        </div>
      </div>
    </>
  );
}
export function NoAccess() {
  return (
    <div className="page-top narrow">
      <Empty
        icon={ShieldCheck}
        title="Esta cuenta no es administradora."
        text="El panel está reservado al equipo. Para administrar, registra una cuenta de equipo desde el ingreso de administración y pide al propietario que habilite su acceso."
      >
        <Link className="button primary" to="/pedidos">
          Ir a mis pedidos
        </Link>
        <Link className="button secondary" to="/ingresar">
          Mi cuenta
        </Link>
      </Empty>
    </div>
  );
}
