import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useSession, useToast } from "./context";
import {
  errorMessage,
  login,
  loginClient,
  register,
  registerClient,
  resetPassword,
} from "./services";
import { invitationSchema } from "./model";
import { Loading } from "./ui";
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
    [visible, setVisible] = useState(false),
    [enteredName, setEnteredName] = useState(
      profile?.name || user?.displayName || "",
    ),
    [enteredPhone, setEnteredPhone] = useState(profile?.phone || "");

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
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setError("");
    setBusy(true);
    setAuthBusy(true);
    try {
      if (!adminLogin) {
        const name = String(form.get("name") || "")
          .trim()
          .replace(/\s+/g, " ");
        if (name.split(" ").length < 2)
          throw new Error("Escribe tu nombre y apellido.");
        if (mode === "register") {
          const phone = invitationSchema.shape.phone.safeParse(
            String(form.get("phone") || ""),
          );
          if (!phone.success)
            throw new Error(
              phone.error.issues[0]?.message || "Escribe un celular válido.",
            );
          await registerClient(name, phone.data);
        } else await loginClient(name);
        toast(
          mode === "register" ? "Registro completado." : "Sesión iniciada.",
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
            "Cuenta creada. Un administrador debe habilitar tu acceso al equipo.",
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
  if (!entry && !adminLogin && user && (profile || admin))
    return <Navigate to="/nuevo" replace />;

  return (
    <div className="auth-layout minimal-auth">
      <div className="auth-form">
        <h1>{adminLogin ? "Administración" : "Tu invitación"}</h1>
        <p className="page-description">
          {adminLogin
            ? mode === "register"
              ? "Crea tu cuenta. El equipo habilitará tu acceso."
              : mode === "reset"
                ? "Recupera el acceso con tu correo."
                : "Ingresa con tu cuenta del equipo."
            : mode === "register"
              ? "Regístrate para empezar."
              : "Ingresa para completar tus datos."}
        </p>
        {!adminLogin && (
          <div
            className="segmented"
            role="group"
            aria-label="Acceso de clientes"
          >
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
        <form key={mode} onSubmit={submit} className="stack" aria-busy={busy}>
          {(!adminLogin || mode === "register") && (
            <label>
              Nombre completo
              <input
                name="name"
                required
                minLength={3}
                maxLength={100}
                autoComplete="name"
                placeholder="Samuel Valencia"
                defaultValue={
                  adminLogin
                    ? profile?.name || user?.displayName || ""
                    : enteredName
                }
                onChange={(event) => {
                  if (!adminLogin) setEnteredName(event.target.value);
                }}
                disabled={busy}
              />
            </label>
          )}
          {!adminLogin && mode === "register" && (
            <label>
              Celular
              <input
                name="phone"
                type="tel"
                inputMode="tel"
                required
                minLength={7}
                maxLength={24}
                autoComplete="tel"
                placeholder="70012345"
                defaultValue={enteredPhone}
                onChange={(event) => setEnteredPhone(event.target.value)}
                disabled={busy}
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
                      disabled={busy}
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
          {error && (
            <p role="alert" className="error-box">
              {error}
            </p>
          )}
          <button disabled={busy} className="button primary full" type="submit">
            {busy && <span className="spinner" />}
            {mode === "reset"
              ? "Enviar enlace"
              : mode === "register"
                ? "Continuar"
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
        </form>
        <details className="auth-options">
          <summary>Más opciones</summary>
          {adminLogin ? (
            <>
              <Link className="text-link" to="/ingresar">
                Acceso de clientes
              </Link>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() =>
                  changeMode(mode === "register" ? "login" : "register")
                }
              >
                {mode === "register"
                  ? "Ingresar al equipo"
                  : "Registrar cuenta para el equipo"}
              </button>
            </>
          ) : (
            <>
              <p>
                Tu nombre completo es tu único acceso desde cualquier celular.
                Quien lo conozca podrá consultar y editar tus datos. Si ya está
                registrado por otra persona, añade tu segundo apellido.
              </p>
              <Link className="text-link" to="/admin/ingresar">
                Administración
              </Link>
            </>
          )}
        </details>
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
