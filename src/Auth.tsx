import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { useSession, useToast } from "./context";
import {
  errorMessage,
  login,
  loginClient,
  register,
  registerClient,
  resetPassword,
} from "./services";
import { InvitationPaper, Loading } from "./ui";
import { sendEmailVerification } from "firebase/auth";

type AuthMode = "login" | "register" | "reset";

export function AuthPage({
  adminLogin = false,
  entry = false,
}: {
  adminLogin?: boolean;
  entry?: boolean;
}) {
  const navigate = useNavigate(),
    location = useLocation(),
    toast = useToast(),
    { user, profile, admin, loading, setAuthBusy } = useSession();
  const [mode, setMode] = useState<AuthMode>(
      location.state?.register ? "register" : "login",
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading && adminLogin && admin) navigate("/admin", { replace: true });
  }, [loading, admin, adminLogin, navigate]);

  function changeMode(next: AuthMode) {
    setMode(next);
    setError("");
    setVisible(false);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    setAuthBusy(true);
    const form = new FormData(e.currentTarget);
    try {
      if (!adminLogin) {
        const name = String(form.get("name") || "")
          .trim()
          .replace(/\s+/g, " ");
        if (name.split(" ").length < 2)
          throw new Error(
            "Escribe tu nombre y apellido, por ejemplo Samuel Valencia.",
          );
        if (mode === "register") await registerClient(name);
        else await loginClient(name);
        toast(
          mode === "register"
            ? "Tu usuario está listo. Ya puedes completar tu invitación."
            : "Bienvenido de nuevo. Puedes continuar tu invitación.",
        );
        navigate("/nuevo", { replace: true });
      } else {
        const email = String(form.get("email") || ""),
          password = String(form.get("password") || "");
        if (mode === "reset") {
          await resetPassword(email);
          toast(
            "Si existe una cuenta con ese correo, recibirás un enlace para recuperar tu contraseña.",
          );
          changeMode("login");
        } else if (mode === "register") {
          const name = String(form.get("name") || "").trim();
          if (name.split(/\s+/).length < 2)
            throw new Error("Escribe tu nombre y apellido.");
          await register(name, email, password);
          toast(
            "Cuenta creada. Revisa tu correo; un administrador debe habilitar tu acceso al equipo.",
          );
          navigate("/admin/sin-acceso", { replace: true });
        } else {
          await login(email, password);
          navigate("/admin", { replace: true });
        }
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setAuthBusy(false);
    }
  }

  if (loading) return <Loading />;
  if (!entry && !adminLogin && user && (profile || admin)) return <Account />;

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
          {mode === "reset"
            ? "Recupera tu acceso."
            : mode === "register"
              ? adminLogin
                ? "Forma parte del equipo."
                : "Tu invitación empieza aquí."
              : adminLogin
                ? "Todo bajo control."
                : "Qué bueno verte."}
        </h1>
        <p className="page-description">
          {adminLogin
            ? mode === "register"
              ? "Crea tu cuenta con correo. Un administrador deberá habilitar tu acceso al panel."
              : mode === "reset"
                ? "Te enviaremos un enlace para crear una nueva contraseña."
                : "Ingresa para revisar los pedidos y acompañar cada celebración."
            : mode === "register"
              ? "Crea tu usuario con tu nombre y apellido. Después podrás completar todos los datos de tu invitación."
              : "Ingresa con el mismo nombre y apellido que registraste para continuar tu invitación."}
        </p>
        {!adminLogin && (
          <div className="segmented" aria-label="Acceso de clientes">
            <button
              type="button"
              className={mode === "login" ? "active" : ""}
              onClick={() => changeMode("login")}
              disabled={busy}
              aria-pressed={mode === "login"}
            >
              Ingresar
            </button>
            <button
              type="button"
              className={mode === "register" ? "active" : ""}
              onClick={() => changeMode("register")}
              disabled={busy}
              aria-pressed={mode === "register"}
            >
              Registrarse
            </button>
          </div>
        )}
        <form key={mode} onSubmit={submit} className="stack">
          {(!adminLogin || mode === "register") && (
            <label>
              Nombre y apellido
              <input
                name="name"
                required
                minLength={3}
                maxLength={100}
                autoComplete="name"
                placeholder="Samuel Valencia"
                defaultValue={profile?.name || user?.displayName || ""}
                disabled={busy}
                aria-describedby={
                  !adminLogin ? "client-access-note" : undefined
                }
              />
            </label>
          )}
          {adminLogin && (
            <>
              <label>
                Correo electrónico
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="tu@correo.com"
                  disabled={busy}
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
                        mode === "register"
                          ? "new-password"
                          : "current-password"
                      }
                      placeholder={
                        mode === "register"
                          ? "Al menos 8 caracteres"
                          : "Tu contraseña"
                      }
                      disabled={busy}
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
            </>
          )}
          {!adminLogin && (
            <p className="secure-caption" id="client-access-note">
              Tu nombre y apellido son tu único acceso desde cualquier celular.
              Quien conozca ese nombre podrá ingresar a tus datos.
              {mode === "register" &&
                " Si ya está registrado, usa otro apellido."}
            </p>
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
                ? adminLogin
                  ? "Registrar mi cuenta de equipo"
                  : "Crear mi usuario"
                : adminLogin
                  ? "Ingresar como administrador"
                  : "Ingresar"}
          </button>
          {adminLogin && mode !== "register" && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => changeMode(mode === "reset" ? "login" : "reset")}
            >
              {mode === "reset" ? "Volver al ingreso" : "Olvidé mi contraseña"}
            </button>
          )}
          {adminLogin && mode !== "reset" && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() =>
                changeMode(mode === "register" ? "login" : "register")
              }
            >
              {mode === "register"
                ? "Ya tengo una cuenta del equipo"
                : "Registrar cuenta para el equipo"}
            </button>
          )}
        </form>
        {adminLogin && (
          <p className="secure-caption">
            <LockKeyhole size={13} />
            Acceso reservado al equipo autorizado.
          </p>
        )}
        <Link
          className="text-link"
          to={adminLogin ? "/ingresar" : "/admin/ingresar"}
        >
          {adminLogin
            ? "Volver al acceso de clientes"
            : "Acceso de administración"}
        </Link>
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
  const { user, profile, admin } = useSession(),
    toast = useToast();
  if (!user) return <AuthPage entry />;
  const name = profile?.name || user.displayName || "Cliente",
    client = profile?.kind === "client";
  return (
    <div className="narrow page-top">
      <span className="eyebrow">MI CUENTA</span>
      <h1>Tu espacio personal.</h1>
      <div className="card account-card">
        <span className="avatar large">{name.charAt(0)}</span>
        <h2>{name}</h2>
        {!client && user.email && <p>{user.email}</p>}
        <span className="badge">{admin ? "Administrador" : "Cliente"}</span>
        {client ? (
          <>
            <p>
              Tu nombre y apellido son tu usuario. Puedes ingresar desde otro
              celular escribiendo el mismo nombre que registraste.
            </p>
            <p>
              Estado del acceso:{" "}
              {profile?.enabled === false ? "Cerrado por el equipo" : "Activo"}.
            </p>
            <Link to="/nuevo" className="button primary">
              Continuar mi invitación
            </Link>
          </>
        ) : user.isAnonymous ? (
          <p>
            Registra tu nombre y apellido en el acceso de clientes para
            continuar con el nuevo sistema de usuarios.
          </p>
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
