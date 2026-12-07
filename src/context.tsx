import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { onIdTokenChanged, type User } from "firebase/auth";
import { auth } from "./firebase";
import { watchAdmin } from "./services";
import type { Admin } from "./model";

const Session = createContext<{
  user: User | null;
  admin: Admin | null;
  loading: boolean;
  roleLoading: boolean;
}>({ user: null, admin: null, loading: true, roleLoading: false });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [admin, setAdmin] = useState<Admin | null>(null),
    [loading, setLoading] = useState(true),
    [roleLoading, setRoleLoading] = useState(false);
  const [, refresh] = useState(0);
  useEffect(() => {
    let stop: undefined | (() => void);
    const unsub = onIdTokenChanged(auth, (u) => {
      stop?.();
      setUser(u);
      refresh((v) => v + 1);
      setAdmin(null);
      setRoleLoading(!!u);
      if (!u) {
        setLoading(false);
        return;
      }
      stop = watchAdmin(
        u.uid,
        (a) => {
          setAdmin(a);
          setLoading(false);
          setRoleLoading(false);
        },
        () => {
          setLoading(false);
          setRoleLoading(false);
        },
      );
    });
    return () => {
      unsub();
      stop?.();
    };
  }, []);
  return (
    <Session.Provider value={{ user, admin, loading, roleLoading }}>
      {children}
    </Session.Provider>
  );
}
export const useSession = () => useContext(Session);
const ToastContext = createContext<(message: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => setMessage(""), 6500);
      return () => clearTimeout(timer);
    }
  }, [message]);
  return (
    <ToastContext.Provider value={setMessage}>
      {children}
      <div aria-live="polite" className={"toast " + (message ? "show" : "")}>
        {message}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);
