import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { onIdTokenChanged, type User } from "firebase/auth";
import { auth } from "./firebase";
import { watchAdmin, watchProfile } from "./services";
import type { Admin, Profile } from "./model";

const Session = createContext<{
  user: User | null;
  admin: Admin | null;
  profile: Profile | null;
  loading: boolean;
  roleLoading: boolean;
  profileLoading: boolean;
  authBusy: boolean;
  setAuthBusy: (busy: boolean) => void;
}>({
  user: null,
  admin: null,
  profile: null,
  loading: true,
  roleLoading: false,
  profileLoading: false,
  authBusy: false,
  setAuthBusy: () => {},
});
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [admin, setAdmin] = useState<Admin | null>(null),
    [profile, setProfile] = useState<Profile | null>(null),
    [loading, setLoading] = useState(true),
    [roleLoading, setRoleLoading] = useState(false),
    [profileLoading, setProfileLoading] = useState(false),
    [authBusy, setAuthBusy] = useState(false);
  const [, refresh] = useState(0);
  useEffect(() => {
    let stop: undefined | (() => void);
    let stopProfile: undefined | (() => void);
    const unsub = onIdTokenChanged(auth, (u) => {
      stop?.();
      stopProfile?.();
      setUser(u);
      refresh((v) => v + 1);
      setAdmin(null);
      setProfile(null);
      setRoleLoading(!!u);
      setProfileLoading(!!u);
      if (!u) {
        setLoading(false);
        return;
      }
      let adminReady = false,
        profileReady = false;
      const ready = () => {
        if (adminReady && profileReady) setLoading(false);
      };
      stop = watchAdmin(
        u.uid,
        (a) => {
          setAdmin(a);
          adminReady = true;
          ready();
          setRoleLoading(false);
        },
        () => {
          adminReady = true;
          ready();
          setRoleLoading(false);
        },
      );
      stopProfile = watchProfile(
        u.uid,
        (p) => {
          setProfile(p);
          profileReady = true;
          setProfileLoading(false);
          ready();
        },
        () => {
          profileReady = true;
          setProfileLoading(false);
          ready();
        },
      );
    });
    return () => {
      unsub();
      stop?.();
      stopProfile?.();
    };
  }, []);
  return (
    <Session.Provider
      value={{
        user,
        admin,
        profile,
        loading,
        roleLoading,
        profileLoading,
        authBusy,
        setAuthBusy,
      }}
    >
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
