import { useEffect, useState, type ReactNode } from "react";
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
  LayoutDashboard,
  Images,
  LogOut,
  Menu,
  MoreHorizontal,
  QrCode,
  ShieldCheck,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { useSession, useToast } from "./context";
import { errorMessage, logout } from "./services";
import { Brand, Loading, PwaNotice } from "./ui";
import { AuthPage } from "./Auth";
import { EditInvitation } from "./InvitationForm";
import ClientInvitation from "./ClientInvitation";
import ClientEditNotifications from "./ClientEditNotifications";
import { Orders } from "./Orders";
import { NoAccess, QrPage, UserManagement } from "./Admin";
import Designs from "./Designs";
import OrderDesignStudio from "./OrderDesignStudio";

export default function App() {
  const {
    user,
    admin,
    profile,
    loading,
    roleLoading,
    profileLoading,
    authBusy,
  } = useSession();
  const location = useLocation(),
    navigate = useNavigate(),
    toast = useToast();
  const [menu, setMenu] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine);
  const adminArea = location.pathname.startsWith("/admin");
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    setMenu(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  async function signOut() {
    try {
      await logout();
      navigate("/ingresar");
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  const entry = (children: ReactNode) => (
    <div className="entry-page">
      <header className="entry-header">
        <Brand />
      </header>
      <main className="entry-content">{children}</main>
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
      <div className="access-message">
        <ShieldCheck size={32} />
        <h1>Acceso cerrado</h1>
        <p>
          El equipo cerró el acceso de {profile.name}. Contacta al administrador
          si necesitas modificar tu invitación.
        </p>
        <button className="button secondary" onClick={signOut}>
          Volver al ingreso
        </button>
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
        <Route
          path="/ingresar"
          element={<AuthPage key="client-access" entry />}
        />
        <Route
          path="/admin/ingresar"
          element={<AuthPage key="admin-access" adminLogin entry />}
        />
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
  const offlineNotice = offline && (
    <div className="offline-banner" role="status">
      <WifiOff size={18} />
      Sin conexión. Puedes editar el borrador; conéctate para enviarlo.
    </div>
  );
  if (!adminArea)
    return (
      <div className="client-app">
        <header className="client-header">
          <Brand />
          <div className="client-session">
            <span>{profile?.name || user.displayName}</span>
            <details className="client-options">
              <summary aria-label="Abrir opciones">
                <MoreHorizontal size={24} />
              </summary>
              <div>
                {admin && <Link to="/admin">Administración</Link>}
                <button onClick={signOut}>
                  <LogOut size={17} />
                  Cerrar sesión
                </button>
              </div>
            </details>
          </div>
        </header>
        {offlineNotice}
        <main className="client-main">
          <Routes>
            <Route
              path="/"
              element={<Navigate to={admin ? "/admin" : "/nuevo"} replace />}
            />
            <Route
              path="/nuevo"
              element={<ClientInvitation key={user.uid} />}
            />
            <Route path="/pedidos/:id/editar" element={<EditInvitation />} />
            <Route path="*" element={<Navigate to="/nuevo" replace />} />
          </Routes>
        </main>
        <PwaNotice />
        <ClientEditNotifications />
      </div>
    );
  if (!admin) return entry(<NoAccess />);
  const links = [
    { to: "/admin", label: "Pedidos", icon: LayoutDashboard, end: true },
    { to: "/admin/disenos", label: "Diseños", icon: Images },
    { to: "/admin/usuarios", label: "Usuarios y equipo", icon: Users },
    { to: "/admin/qr", label: "Código QR", icon: QrCode },
  ];
  const title =
    location.pathname === "/admin/usuarios"
      ? "Usuarios y equipo"
      : location.pathname === "/admin/qr"
        ? "Código QR"
        : location.pathname === "/admin/disenos"
          ? "Diseños"
          : location.pathname.startsWith("/admin/pedidos/")
            ? "Imagen final"
            : "Pedidos";
  const sidebar = (
    <>
      <div className="brand-link">
        <Brand />
      </div>
      <div className="sidebar-label">ADMINISTRACIÓN</div>
      <nav className="side-nav">
        {links.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              isActive ||
              (to === "/admin" &&
                location.pathname.startsWith("/admin/pedidos/"))
                ? "active"
                : ""
            }
          >
            <Icon size={20} strokeWidth={2} />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <Link to="/nuevo">Vista de cliente</Link>
        <button onClick={signOut}>
          <LogOut size={18} />
          Cerrar sesión
        </button>
      </div>
    </>
  );
  return (
    <div className="app admin-app">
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
              onClick={() => setMenu(false)}
              aria-label="Cerrar menú"
            >
              <X size={22} />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="main-shell">
        <header className="topbar">
          <button
            className="icon-button menu-button"
            aria-label="Abrir menú"
            onClick={() => setMenu(true)}
          >
            <Menu size={24} />
          </button>
          <div className="breadcrumb">
            <span>Administración</span>
            <span>/</span>
            <strong>{title}</strong>
          </div>
          <span className="admin-session-name">
            {profile?.name || user.displayName || "Administrador"}
          </span>
        </header>
        {offlineNotice}
        <main className="main-content">
          <Routes>
            <Route path="/admin" element={<Orders adminView />} />
            <Route path="/admin/disenos" element={<Designs />} />
            <Route
              path="/admin/pedidos/:id/diseno"
              element={<OrderDesignStudio />}
            />
            <Route path="/admin/usuarios" element={<UserManagement />} />
            <Route path="/admin/qr" element={<QrPage />} />
            <Route
              path="/admin/sin-acceso"
              element={<Navigate to="/admin" replace />}
            />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
        </main>
      </div>
      <PwaNotice />
      <ClientEditNotifications />
    </div>
  );
}
