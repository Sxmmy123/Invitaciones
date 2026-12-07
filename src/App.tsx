import { useEffect, useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  CircleHelp,
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { useSession, useToast } from "./context";
import { errorMessage, logout } from "./services";
import { Brand, Loading, Onboarding, PwaNotice } from "./ui";
import { AuthPage } from "./Auth";
import InvitationForm, { EditInvitation } from "./InvitationForm";
import ClientEditNotifications from "./ClientEditNotifications";
import { Orders } from "./Orders";
import { NoAccess, QrPage, UserManagement } from "./Admin";

export default function App() {
  const {
      user,
      admin,
      profile,
      loading,
      roleLoading,
      profileLoading,
      authBusy,
    } = useSession(),
    location = useLocation(),
    navigate = useNavigate(),
    toast = useToast();
  const adminArea = location.pathname.startsWith("/admin");
  const [menu, setMenu] = useState(false),
    [help, setHelp] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const online = () => setOffline(!navigator.onLine);
    window.addEventListener("online", online);
    window.addEventListener("offline", online);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", online);
    };
  }, []);
  useEffect(() => {
    setMenu(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  const links =
    adminArea && admin
      ? [
          { to: "/admin", label: "Pedidos", icon: LayoutDashboard, end: true },
          { to: "/admin/usuarios", label: "Usuarios y equipo", icon: Users },
          { to: "/admin/qr", label: "Mi código QR", icon: QrCode },
        ]
      : [
          { to: "/nuevo", label: "Nueva invitación", icon: Plus },
          { to: "/pedidos", label: "Mis pedidos", icon: ClipboardList },
          {
            to: "/ingresar",
            label: "Mi cuenta",
            icon: UserRound,
          },
        ];
  const title =
    location.pathname === "/nuevo"
      ? "Nueva invitación"
      : /^\/pedidos\/[^/]+\/editar$/.test(location.pathname)
        ? "Editar invitación"
        : location.pathname === "/pedidos"
          ? "Mis pedidos"
          : location.pathname === "/admin/usuarios"
            ? "Usuarios y equipo"
            : location.pathname === "/admin/qr"
              ? "Código QR"
              : adminArea
                ? "Administración"
                : "Mi cuenta";
  async function signOut() {
    try {
      await logout();
      navigate("/ingresar");
      toast("Cerraste tu sesión.");
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  const entry = (content: React.ReactNode) => (
    <div className="entry-page">
      <header className="entry-header">
        <Link to="/ingresar" aria-label="Invita Studio, inicio">
          <Brand />
        </Link>
        <span>UN DETALLE. UN GRAN RECUERDO.</span>
      </header>
      <main className="entry-content">{content}</main>
      <footer className="entry-footer">
        Invita Studio · Cada celebración empieza contigo.
      </footer>
      <PwaNotice />
    </div>
  );
  if (loading || (!authBusy && (roleLoading || profileLoading)))
    return entry(<Loading />);
  if (
    profile?.enabled === false &&
    !admin &&
    !authBusy &&
    location.pathname !== "/admin/ingresar"
  )
    return entry(
      <div className="narrow page-top">
        <ShieldCheck size={34} />
        <h1>Acceso deshabilitado.</h1>
        <p className="page-description">
          El equipo cerró el acceso de {profile.name}. Tus pedidos siguen
          registrados. Contacta al administrador si necesitas hacer otra
          modificación.
        </p>
        <button className="button secondary" onClick={signOut}>
          Volver al ingreso
        </button>
        <p>
          <Link className="text-link" to="/admin/ingresar">
            Administración
          </Link>
        </p>
      </div>,
    );
  if (
    !user ||
    (!profile && !admin) ||
    authBusy ||
    location.pathname === "/admin/ingresar"
  )
    return entry(
      <Routes>
        <Route path="/ingresar" element={<AuthPage entry />} />
        <Route path="/admin/ingresar" element={<AuthPage adminLogin entry />} />
        <Route
          path="*"
          element={
            <Navigate
              to={adminArea ? "/admin/ingresar" : "/ingresar"}
              replace
            />
          }
        />
      </Routes>,
    );
  const sidebar = (
    <>
      <Link
        to={adminArea && admin ? "/admin" : "/nuevo"}
        className="brand-link"
      >
        <Brand />
      </Link>
      <div className="sidebar-label">
        {adminArea && admin ? "ADMINISTRACIÓN" : "TU ESPACIO CREATIVO"}
      </div>
      <nav className="side-nav">
        {links.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            end={end}
            to={to}
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <Icon size={19} strokeWidth={1.7} />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-story">
        <div className="sidebar-art">
          <GraduationCap size={40} strokeWidth={1.1} />
          <span>✦</span>
          <i>✧</i>
        </div>
        <p>
          Los grandes momentos
          <br />
          empiezan con <em>un detalle.</em>
        </p>
        <span>HAGÁMOSLO ESPECIAL</span>
      </div>
      <div className="sidebar-bottom">
        <button onClick={() => setHelp(true)}>
          <CircleHelp size={18} />
          ¿Cómo funciona?
        </button>
        {admin ? (
          <Link to={adminArea ? "/nuevo" : "/admin"}>
            <ShieldCheck size={18} />
            {adminArea ? "Vista de cliente" : "Panel de administración"}
          </Link>
        ) : (
          <Link to="/admin/ingresar">
            <ShieldCheck size={18} />
            Acceso de administración
          </Link>
        )}
        {user && (
          <button onClick={signOut}>
            <LogOut size={18} />
            Cerrar sesión
          </button>
        )}
        <div className="sidebar-footnote">
          HECHO CON CUIDADO, PARA CELEBRAR.
        </div>
      </div>
    </>
  );
  return (
    <div className={"app " + (adminArea ? "admin-app" : "")}>
      <aside className="sidebar">{sidebar}</aside>
      {menu && (
        <div className="mobile-menu">
          <button
            className="mobile-menu-backdrop"
            onClick={() => setMenu(false)}
            aria-label="Cerrar menú"
          />
          <aside className="sidebar mobile-open">
            <button
              className="icon-button mobile-close"
              aria-label="Cerrar menú"
              onClick={() => setMenu(false)}
            >
              <X size={20} />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="main-shell">
        <header className="topbar">
          <button
            aria-label="Abrir menú"
            className="icon-button menu-button"
            onClick={() => setMenu(true)}
          >
            <Menu size={22} />
          </button>
          <div className="breadcrumb">
            <span>{adminArea ? "Invita Studio" : "Tu espacio"}</span>
            <span>/</span>
            <strong>{title}</strong>
          </div>
          <div className="topbar-right">
            <span className="topbar-caption">
              <Sparkles size={15} />
              Cada detalle cuenta
            </span>
            <Link
              className="user-chip"
              to={adminArea && admin ? "/admin/usuarios" : "/ingresar"}
              aria-label="Mi cuenta"
            >
              <span className="avatar">
                {(user?.displayName || user?.email || "T")
                  .charAt(0)
                  .toUpperCase()}
              </span>
              <span>
                {profile?.name ||
                  user?.displayName ||
                  (admin ? "Admin" : "Tu espacio")}
                <small>
                  {adminArea && admin
                    ? "Administrador"
                    : user
                      ? "Cliente"
                      : "Bienvenido"}
                </small>
              </span>
            </Link>
          </div>
        </header>
        {offline && (
          <div className="offline-banner" role="status">
            <WifiOff size={16} />
            Estás sin conexión. Puedes seguir editando el borrador; necesitarás
            internet para enviarlo.
          </div>
        )}
        <main className="main-content">
          {loading ? (
            <Loading />
          ) : (
            <Routes>
              <Route
                path="/"
                element={<Navigate to={admin ? "/admin" : "/nuevo"} replace />}
              />
              <Route
                path="/nuevo"
                element={<InvitationForm key={user?.uid} />}
              />
              <Route path="/pedidos/:id/editar" element={<EditInvitation />} />
              <Route path="/pedidos" element={<Orders />} />
              <Route path="/ingresar" element={<AuthPage />} />
              <Route path="/admin/ingresar" element={<AuthPage adminLogin />} />
              <Route path="/admin/sin-acceso" element={<NoAccess />} />
              <Route path="/admin" element={<Orders adminView />} />
              <Route path="/admin/usuarios" element={<UserManagement />} />
              <Route path="/admin/qr" element={<QrPage />} />
              <Route
                path="*"
                element={
                  <div className="empty">
                    <h1>Esta página no está aquí.</h1>
                    <Link to="/nuevo" className="button primary">
                      Volver al formulario
                    </Link>
                  </div>
                }
              />
            </Routes>
          )}
        </main>
        <footer className="page-footer">
          <Brand />
          <p>Un detalle hoy. Un recuerdo para siempre.</p>
          <span>© {new Date().getFullYear()} Invita Studio</span>
        </footer>
      </div>
      <nav className="tab-bar" aria-label="Navegación principal">
        {links.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            end={end}
            to={to}
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <Icon size={21} />
            <span>
              {label === "Ingresar"
                ? "Mi cuenta"
                : label === "Nueva invitación"
                  ? "Crear"
                  : label === "Usuarios y equipo"
                    ? "Usuarios"
                    : label}
            </span>
          </NavLink>
        ))}
      </nav>
      <PwaNotice />
      <ClientEditNotifications />
      <Onboarding open={help} onOpenChange={setHelp} />
    </div>
  );
}
