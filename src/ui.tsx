import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  GraduationCap,
  Mail,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Invitation } from "./model";
import { useRegisterSW } from "virtual:pwa-register/react";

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
        <p className="paper-footer">Agradecemos su gentil concurrencia</p>
        <span className="paper-flower">✧</span>
      </div>
    </div>
  );
}
const slides = [
  {
    icon: GraduationCap,
    title: "Un momento que merece celebrarse.",
    text: "Cuéntanos los detalles de tu graduación. Aquí empieza tu invitación.",
  },
  {
    icon: Sparkles,
    title: "Cada detalle, a tu manera.",
    text: "Completa el acto, la recepción y los padrinos. Elige cuántas invitaciones necesitas.",
  },
  {
    icon: Check,
    title: "Nosotros nos encargamos.",
    text: "Revisaremos tu pedido y confirmaremos cantidad y precio. Con tu cuenta podrás ver el avance.",
  },
];
export function Onboarding({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [page, setPage] = useState(0),
    slide = slides[page],
    Icon = slide.icon;
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Así de sencillo">
      <motion.div
        className="onboard"
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        onDragEnd={(_, info) => {
          if (info.offset.x < -45) setPage(Math.min(2, page + 1));
          if (info.offset.x > 45) setPage(Math.max(0, page - 1));
        }}
      >
        <div className="onboard-art">
          <Icon size={62} strokeWidth={1} />
          <span>✦</span>
        </div>
        <AnimatePresence mode="wait">
          <motion.div
            key={page}
            initial={{ opacity: 0, x: 15 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -15 }}
          >
            <h3>{slide.title}</h3>
            <p>{slide.text}</p>
          </motion.div>
        </AnimatePresence>
        <div className="carousel-dots">
          {slides.map((_, i) => (
            <button
              key={i}
              aria-label={"Paso " + (i + 1)}
              className={i === page ? "active" : ""}
              onClick={() => setPage(i)}
            />
          ))}
        </div>
      </motion.div>
      <div className="actions">
        <button
          className="button secondary"
          disabled={page === 0}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft size={17} />
          Anterior
        </button>
        <button
          className="button primary"
          onClick={() => (page === 2 ? onOpenChange(false) : setPage(page + 1))}
        >
          {page === 2 ? "Empezar mi invitación" : "Siguiente"}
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
