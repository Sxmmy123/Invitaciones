import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { useSession, useToast } from "./context";
import { errorMessage, login, register, resetPassword } from "./services";
import { InvitationPaper, Loading } from "./ui";
import { sendEmailVerification } from "firebase/auth";

export function AuthPage({ adminLogin = false }: { adminLogin?: boolean }) {
  const navigate = useNavigate(),
    location = useLocation(),
    toast = useToast(),
    { user, admin, loading } = useSession();
  const [mode, setMode] = useState<"login" | "register" | "reset">(
      location.state?.register ? "register" : "login",
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!loading && adminLogin && admin) navigate("/admin", { replace: true });
  }, [loading, admin, adminLogin, navigate]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(e.currentTarget);
    try {
      const email = String(form.get("email")),
        password = String(form.get("password"));
      if (mode === "reset") {
        await resetPassword(email);
        toast(
          "Si existe una cuenta con ese correo, recibirás un enlace para recuperar tu contraseña.",
        );
        setMode("login");
      } else if (mode === "register") {
        const name = String(form.get("name")).trim();
        if (name.split(/\s+/).length < 2)
          throw new Error("Escribe tu nombre y apellido.");
        await register(name, email, password);
        toast("Tu cuenta está lista. Revisa tu correo para verificarla.");
        navigate("/pedidos");
      } else {
        await login(email, password);
        if (adminLogin) navigate("/admin");
        else navigate("/pedidos");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <Loading />;
  if (user && !user.isAnonymous && !adminLogin) return <Account />;
  return (
    <div className="auth-layout">
      <div className="auth-form">
        <span className="eyebrow">
          {adminLogin ? "ESPACIO DE ADMINISTRACIÓN" : "BIENVENIDO A TU ESPACIO"}
        </span>
        <span className="auth-symbol">
          {adminLogin ? <ShieldCheck size={29} /> : <UserRound size={29} />}
        </span>
        <h1>
          {adminLogin
            ? "Todo bajo control."
            : mode === "register"
              ? "Tu historia continúa."
              : mode === "reset"
                ? "Recupera tu acceso."
                : "Qué bueno verte."}
        </h1>
        <p className="page-description">
          {adminLogin
            ? "Ingresa para gestionar los pedidos y acompañar cada celebración."
            : mode === "register"
              ? "Guarda tu pedido y consúltalo desde cualquier dispositivo."
              : "Ingresa para ver tus pedidos y todos sus detalles."}
        </p>
        {!adminLogin && (
          <div className="segmented">
            <button
              className={mode !== "register" ? "active" : ""}
              onClick={() => setMode("login")}
            >
              Ingresar
            </button>
            <button
              className={mode === "register" ? "active" : ""}
              onClick={() => setMode("register")}
            >
              Registrarme
            </button>
          </div>
        )}
        <form onSubmit={submit} className="stack">
          {mode === "register" && (
            <label>
              Nombre y apellido
              <input
                name="name"
                required
                minLength={3}
                maxLength={100}
                autoComplete="name"
                placeholder="Cómo te llamas"
                defaultValue={user?.displayName || ""}
              />
            </label>
          )}
          <label>
            Correo electrónico
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="tu@correo.com"
            />
          </label>
          {mode !== "reset" && (
            <label>
              Contraseña
              <span className="password-input">
                <input
                  name="password"
                  type={visible ? "text" : "password"}
                  required
                  minLength={mode === "register" ? 8 : 1}
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  placeholder={
                    mode === "register"
                      ? "Al menos 8 caracteres"
                      : "Tu contraseña"
                  }
                />
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setVisible(!visible)}
                  aria-label={
                    visible ? "Ocultar contraseña" : "Mostrar contraseña"
                  }
                >
                  {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </span>
            </label>
          )}
          {error && (
            <p role="alert" className="error-box">
              {error}
            </p>
          )}
          <button disabled={busy} className="button primary full" type="submit">
            {busy ? <span className="spinner" /> : null}
            {mode === "reset"
              ? "Enviar enlace"
              : mode === "register"
                ? "Crear mi cuenta"
                : adminLogin
                  ? "Ingresar como administrador"
                  : "Ingresar"}
          </button>
          {mode !== "register" && (
            <button
              type="button"
              className="text-button"
              onClick={() => setMode(mode === "reset" ? "login" : "reset")}
            >
              {mode === "reset" ? "Volver al ingreso" : "Olvidé mi contraseña"}
            </button>
          )}
        </form>
        <p className="secure-caption">
          <LockKeyhole size={13} />
          Tus datos se comparten solo con el equipo.
        </p>
        {adminLogin && (
          <Link className="text-link" to="/nuevo">
            Volver al formulario de clientes
          </Link>
        )}
      </div>
      <div className="auth-visual">
        <div className="auth-orbit" />
        <InvitationPaper data={{}} />
        <p>
          Para esos días
          <br />
          <em>que se quedan contigo.</em>
        </p>
      </div>
    </div>
  );
}
export function Account() {
  const { user, admin } = useSession(),
    toast = useToast();
  if (!user) return <AuthPage />;
  return (
    <div className="narrow page-top">
      <span className="eyebrow">MI CUENTA</span>
      <h1>Tu espacio personal.</h1>
      <div className="card account-card">
        <span className="avatar large">
          {(user.displayName || "C").charAt(0)}
        </span>
        <h2>{user.displayName || "Cliente"}</h2>
        <p>{user.email || "Sesión anónima"}</p>
        <span className="badge">{admin ? "Administrador" : "Cliente"}</span>
        {user.isAnonymous ? (
          <>
            <p>
              Convierte tu sesión en una cuenta para conservar tus pedidos al
              cambiar de dispositivo.
            </p>
            <Link to="/ingresar" className="button primary">
              Crear mi cuenta
            </Link>
          </>
        ) : (
          !user.emailVerified && (
            <button
              className="button secondary"
              onClick={async () => {
                try {
                  await sendEmailVerification(user);
                  toast("Correo de verificación enviado.");
                } catch (e) {
                  toast(errorMessage(e));
                }
              }}
            >
              Verificar mi correo
            </button>
          )
        )}
      </div>
    </div>
  );
}
