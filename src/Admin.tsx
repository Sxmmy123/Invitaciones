import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Download,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import QRCode from "qrcode";
import { useSession, useToast } from "./context";
import { errorMessage, grantAdmin, watchAdmins, watchUsers } from "./services";
import { publicUrl, type Admin, type Profile } from "./model";
import { Brand, Empty, Loading, Sheet } from "./ui";

export function UserManagement() {
  const { admin, loading, user, roleLoading } = useSession(),
    toast = useToast(),
    [users, setUsers] = useState<Profile[]>([]),
    [admins, setAdmins] = useState<Admin[]>([]),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [open, setOpen] = useState(false),
    [candidate, setCandidate] = useState<Profile | null>(null),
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
    if (!candidate) return;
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
  function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"))
      .trim()
      .toLowerCase();
    const found = users.find((u) => u.email.toLowerCase() === email);
    if (!found) {
      toast(
        "Ese correo aún no tiene una cuenta. Debe registrarse primero en la página.",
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
    (u.name + " " + u.email).toLowerCase().includes(search.toLowerCase()),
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
            Gestiona las cuentas registradas y agrega administradores.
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
          <small>Clientes con nombre y correo</small>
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
            placeholder="Nombre o correo"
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
          text="Las cuentas aparecerán aquí cuando los clientes completen su registro."
        />
      ) : (
        <div className="users-list">
          {filtered.map((u) => {
            const role = admins.find((a) => a.uid === u.uid);
            return (
              <div className="user-row" key={u.uid}>
                <span className="avatar">{u.name.charAt(0)}</span>
                <div>
                  <strong>{u.name}</strong>
                  <span>{u.email}</span>
                </div>
                <span className={"badge " + (role ? "admin-badge" : "")}>
                  {role?.role === "owner"
                    ? "Propietario"
                    : role
                      ? "Administrador"
                      : "Cliente"}
                </span>
                {!role && (
                  <button
                    className="button secondary small"
                    onClick={() => setCandidate(u)}
                  >
                    <ShieldCheck size={15} />
                    Hacer admin
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="field-hint">
        Las sesiones anónimas se convierten en cuentas al registrarse. Cada
        administrador puede ver pedidos y usuarios y agregar miembros al equipo.
      </p>
      <Sheet
        open={open && !candidate}
        onOpenChange={setOpen}
        title="Agregar administrador"
        description="La persona debe tener una cuenta registrada en Invita."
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
        </form>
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
        text="Pide al propietario que habilite tu correo desde el módulo de usuarios. Puedes seguir usando tu cuenta como cliente."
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
