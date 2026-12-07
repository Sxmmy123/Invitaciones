import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Download,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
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
import { publicUrl, type Admin, type Profile } from "./model";
import { Brand, Empty, Loading, Sheet } from "./ui";

function isTeamAccount(profile: Profile) {
  return (
    profile.kind !== "client" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email || "") &&
    !profile.email.toLowerCase().endsWith("@acceso.invita.invalid")
  );
}

const teamRegistrationUrl = new URL("#/admin/ingresar", publicUrl).href;

export function UserManagement() {
  const { admin, loading, user, roleLoading } = useSession(),
    toast = useToast(),
    [users, setUsers] = useState<Profile[]>([]),
    [admins, setAdmins] = useState<Admin[]>([]),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [open, setOpen] = useState(false),
    [candidate, setCandidate] = useState<Profile | null>(null),
    [disableCandidate, setDisableCandidate] = useState<Profile | null>(null),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!admin) return;
    const fail = (e: Error) => {
      setError(errorMessage(e));
      setLoaded(true);
    };
    const a = watchUsers((u) => {
        setUsers(u);
        setLoaded(true);
      }, fail),
      b = watchAdmins(setAdmins, fail);
    return () => {
      a();
      b();
    };
  }, [admin?.uid]);
  if (loading || roleLoading) return <Loading />;
  if (!admin)
    return (
      <Navigate to={user ? "/admin/sin-acceso" : "/admin/ingresar"} replace />
    );
  async function promote() {
    if (!candidate || !isTeamAccount(candidate)) return;
    setBusy(true);
    try {
      await grantAdmin(candidate);
      toast("Acceso de administrador habilitado para " + candidate.name + ".");
      setCandidate(null);
      setOpen(false);
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function changeClientAccess(profile: Profile, enabled: boolean) {
    if (profile.kind !== "client") return;
    setBusy(true);
    try {
      await setClientEnabled(profile, enabled);
      toast(
        "Acceso " +
          (enabled ? "habilitado" : "deshabilitado") +
          " para " +
          profile.name +
          ".",
      );
      setDisableCandidate(null);
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"))
      .trim()
      .toLowerCase();
    const found = users.find(
      (u) => isTeamAccount(u) && u.email.toLowerCase() === email,
    );
    if (!found) {
      toast(
        "Ese correo aún no tiene una cuenta de equipo. Debe registrarse primero desde el acceso de administración.",
      );
      return;
    }
    if (admins.some((a) => a.uid === found.uid)) {
      toast("Esa cuenta ya es administradora.");
      return;
    }
    setCandidate(found);
  }
  const filtered = users.filter((u) =>
    (u.name + " " + (isTeamAccount(u) ? u.email || "" : u.phone || ""))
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
        <button className="button primary" onClick={() => setOpen(true)}>
          <UserPlus size={17} />
          Agregar administrador
        </button>
      </div>
      <div className="stats-grid two">
        <div className="stat-card">
          <span>
            <Users size={18} />
            Cuentas registradas
          </span>
          <strong>{users.length}</strong>
          <small>Clientes por nombre y cuentas del equipo</small>
        </div>
        <div className="stat-card">
          <span>
            <ShieldCheck size={18} />
            Administradores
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
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {!loaded ? (
        <Loading />
      ) : !filtered.length ? (
        <Empty
          icon={Users}
          title="No hay usuarios para mostrar."
          text="Los clientes aparecerán aquí cuando ingresen con su nombre y apellido."
        />
      ) : (
        <div className="users-list">
          {filtered.map((u) => {
            const role = admins.find((a) => a.uid === u.uid);
            const client = u.kind === "client";
            return (
              <div className="user-row" key={u.uid}>
                <span className="avatar">{u.name.charAt(0)}</span>
                <div>
                  <strong>{u.name}</strong>
                  <span>
                    {isTeamAccount(u) ? (
                      u.email
                    ) : u.phone?.trim() ? (
                      <a
                        className="text-link"
                        href={"tel:" + u.phone.replace(/[^+\d]/g, "")}
                        aria-label={"Llamar a " + u.name + ": " + u.phone}
                      >
                        {u.phone}
                      </a>
                    ) : (
                      "Celular pendiente"
                    )}
                  </span>
                </div>
                <span className={"badge " + (role ? "admin-badge" : "")}>
                  {client && u.enabled === false
                    ? "Deshabilitado"
                    : role?.role === "owner"
                      ? "Propietario"
                      : role
                        ? "Administrador"
                        : client
                          ? "Cliente"
                          : "Equipo por habilitar"}
                </span>
                {client ? (
                  <button
                    className="button secondary small"
                    disabled={busy}
                    aria-label={
                      (u.enabled === false
                        ? "Habilitar acceso de "
                        : "Deshabilitar acceso de ") + u.name
                    }
                    onClick={() =>
                      u.enabled === false
                        ? changeClientAccess(u, true)
                        : setDisableCandidate(u)
                    }
                  >
                    {u.enabled === false ? (
                      <UserCheck size={15} />
                    ) : (
                      <UserRoundX size={15} />
                    )}
                    {u.enabled === false
                      ? "Habilitar acceso"
                      : "Deshabilitar acceso"}
                  </button>
                ) : !role && isTeamAccount(u) ? (
                  <button
                    className="button secondary small"
                    onClick={() => setCandidate(u)}
                  >
                    <ShieldCheck size={15} />
                    Hacer admin
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      <p className="field-hint">
        Los clientes ingresan con su nombre y apellido desde cualquier
        dispositivo. Puedes deshabilitar su acceso conservando sus pedidos. Cada
        administrador puede ver pedidos y usuarios y agregar miembros al equipo.
      </p>
      <Sheet
        open={open && !candidate}
        onOpenChange={setOpen}
        title="Agregar administrador"
        description="La persona debe tener una cuenta de equipo con correo y contraseña. Las cuentas de clientes no pueden convertirse en administradores."
      >
        <form onSubmit={find} className="stack">
          <label>
            Correo del nuevo administrador
            <input
              type="email"
              name="email"
              required
              placeholder="persona@correo.com"
            />
          </label>
          <button type="submit" className="button primary full">
            Buscar cuenta
          </button>
          <p className="field-hint">
            Comparte este enlace para que la otra persona lo abra desde su
            dispositivo y elija «Registrar cuenta para el equipo». Después,
            busca aquí su correo para habilitarla.
          </p>
          <label>
            Enlace de acceso para el equipo
            <input
              readOnly
              value={teamRegistrationUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <button
            type="button"
            className="button secondary full"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(teamRegistrationUrl);
                toast("Enlace del equipo copiado.");
              } catch {
                toast("Selecciona y copia el enlace visible para compartirlo.");
              }
            }}
          >
            Copiar enlace para el equipo
          </button>
        </form>
      </Sheet>
      <Sheet
        open={!!disableCandidate}
        onOpenChange={(v) => !v && !busy && setDisableCandidate(null)}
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
            className="button secondary"
            disabled={busy}
            onClick={() => setDisableCandidate(null)}
          >
            Cancelar
          </button>
          <button
            className="button primary"
            disabled={busy}
            onClick={() =>
              disableCandidate && changeClientAccess(disableCandidate, false)
            }
          >
            {busy ? <span className="spinner" /> : <UserRoundX size={17} />}
            Deshabilitar acceso
          </button>
        </div>
      </Sheet>
      <Sheet
        open={!!candidate}
        onOpenChange={(v) => !v && setCandidate(null)}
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
            className="button secondary"
            onClick={() => setCandidate(null)}
          >
            Cancelar
          </button>
          <button className="button primary" onClick={promote} disabled={busy}>
            {busy ? <span className="spinner" /> : <ShieldCheck size={17} />}
            Confirmar acceso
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
