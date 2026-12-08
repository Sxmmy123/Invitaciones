import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "motion/react";
import { Download, GraduationCap, Mail, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Invitation } from "./model";
import { useRegisterSW } from "virtual:pwa-register/react";
import { resolveReception } from "../functions/src/reception-data.js";

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark">
        <Mail size={21} />
        <i />
      </span>
      <span>
        invita<span className="brand-studio">STUDIO</span>
      </span>
    </span>
  );
}
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                className="sheet-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              {...(!description ? { "aria-describedby": undefined } : {})}
            >
              <motion.div
                className={"sheet " + (wide ? "sheet-wide" : "")}
                initial={{ opacity: 0, y: 32 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 32 }}
              >
                <div className="sheet-handle" />
                <Dialog.Close
                  className="icon-button sheet-close"
                  aria-label="Cerrar"
                >
                  <X size={20} />
                </Dialog.Close>
                <Dialog.Title>{title}</Dialog.Title>
                {description && (
                  <Dialog.Description>{description}</Dialog.Description>
                )}
                <div className="sheet-content">{children}</div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
export function InvitationPaper({
  data,
  small = false,
}: {
  data: Partial<Invitation>;
  small?: boolean;
}) {
  const date = data.eventDate ? new Date(data.eventDate + "T12:00:00") : null;
  const reception = resolveReception(data);
  return (
    <div className={"invitation-paper " + (small ? "paper-small" : "")}>
      <div className="paper-inner">
        <div className="paper-crest">
          <span />
          <GraduationCap size={34} strokeWidth={1} />
          <span />
        </div>
        <p className="paper-eyebrow">CON ALEGRÍA TE INVITAMOS A LA</p>
        <h3>Graduación</h3>
        <div className="paper-rule" />
        <p className="paper-graduate">{data.graduate || "Tu nombre aquí"}</p>
        <p className="paper-school">
          {data.school || "Promoción " + (data.year || 2026)}
        </p>
        <p className="paper-message">
          Hay momentos que se convierten
          <br />
          en recuerdos para siempre.
        </p>
        <div className="paper-date">
          <span>
            {date
              ? date.toLocaleDateString("es-BO", { month: "long" })
              : "DICIEMBRE"}
          </span>
          <strong>{date ? date.getDate() : "18"}</strong>
          <span>
            {data.eventTime || "18:00"}
            <br />
            {data.year || 2026}
          </span>
        </div>
        <p className="paper-venue">{data.venue || "Un lugar para celebrar"}</p>
        <p className="paper-address">
          {data.address || "Tu historia está por comenzar"}
        </p>
        {reception.enabled && (
          <p className="paper-address">
            Recepción:{" "}
            {reception.samePlace ? "En el mismo lugar" : reception.venue}
            {!reception.samePlace && reception.address && (
              <>
                <br />
                {reception.address}
              </>
            )}
          </p>
        )}
        <p className="paper-footer">Agradecemos su gentil concurrencia</p>
        <span className="paper-flower">✧</span>
      </div>
    </div>
  );
}
export function Onboarding({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Cómo llenar la invitación"
    >
      <div className="stack">
        <ol className="fill-guide">
          <li>
            <strong>Nombre del graduado o graduada</strong>
            <p>
              Escribe sus nombres y apellidos como deben imprimirse. Ejemplo:
              María José Pérez Álvarez. Revisa las tildes.
            </p>
          </li>
          <li>
            <strong>Fecha, hora y lugar</strong>
            <p>
              Completa la unidad educativa, fecha, hora, lugar y ciudad. La
              dirección es opcional. Ejemplo: Teatro Municipal, a las 18:00.
            </p>
          </li>
          <li>
            <strong>Datos opcionales</strong>
            <p>
              Los padres son opcionales. Si hay recepción, elige si será en el
              mismo lugar o indica otro lugar; su dirección también es opcional.
              Añade solo los padrinos necesarios, hasta 7, con su tipo y nombre
              completo.
            </p>
          </li>
          <li>
            <strong>Cantidad y revisión</strong>
            <p>
              Indica la cantidad y las notas. Revisa todo y pulsa Enviar
              invitación. Si estás editando, pulsa Guardar cambios y avisar.
            </p>
          </li>
        </ol>
        <p className="fill-guide-note">
          Tu borrador se guarda automáticamente en este navegador. Si cierras la
          página, vuelve e ingresa con el mismo nombre completo para continuar.
        </p>
        <button
          type="button"
          className="button primary full"
          onClick={() => onOpenChange(false)}
        >
          Entendido
        </button>
      </div>
    </Sheet>
  );
}
export function PwaNotice() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  const [install, setInstall] = useState<
    (Event & { prompt: () => Promise<void> }) | null
  >(null);
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstall(e as Event & { prompt: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);
  return (
    <>
      {needRefresh && (
        <div className="update-notice">
          Hay una versión nueva.
          <button onClick={() => updateServiceWorker(true)}>Actualizar</button>
        </div>
      )}
      {install && (
        <button
          className="install-button"
          onClick={async () => {
            await install.prompt();
            setInstall(null);
          }}
        >
          <Download size={16} /> Instalar app
        </button>
      )}
    </>
  );
}
export function Empty({
  icon: Icon = Mail,
  title,
  text,
  children,
}: {
  icon?: typeof Mail;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span>
        <Icon size={30} strokeWidth={1.3} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading">
      <span className="spinner" /> Preparando tu espacio…
    </div>
  );
}
