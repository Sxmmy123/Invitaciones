import { useEffect, useRef, useState } from "react";
import { useFieldArray, useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "motion/react";
import {
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileCheck2,
  Flower2,
  GraduationCap,
  LockKeyhole,
  Minus,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import {
  emptyInvitation,
  invitationSchema,
  type Invitation,
  type Order,
} from "./model";
import { useSession } from "./context";
import {
  createOrder,
  errorMessage,
  getOrder,
  updateClientOrder,
} from "./services";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import { InvitationPaper, Loading, Onboarding } from "./ui";

const steps = [
  { name: "Datos personales", short: "Personal", icon: Users },
  { name: "Acto de graduación", short: "Acto", icon: GraduationCap },
  { name: "Detalles especiales", short: "Detalles", icon: Flower2 },
  { name: "Revisar pedido", short: "Revisar", icon: FileCheck2 },
];
const stepFields: FieldPath<Invitation>[][] = [
  ["customerName", "phone", "graduate", "father", "mother"],
  ["school", "eventDate", "eventTime", "venue", "address", "city", "year"],
  ["reception", "receptionVenue", "receptionAddress", "sponsors"],
  ["quantity", "notes"],
];

export function EditInvitation() {
  const { id } = useParams();
  const [order, setOrder] = useState<Order | null>(null),
    [error, setError] = useState("");
  const { user } = useSession();
  useEffect(() => {
    let active = true;
    setOrder(null);
    setError("");
    getOrder(id || "")
      .then((value) => {
        if (value.ownerId !== user?.uid)
          throw new Error("Solo puedes editar tus propias invitaciones.");
        if (active) setOrder(value);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [id, user?.uid]);
  if (error)
    return (
      <div className="page-top">
        <p className="error-box" role="alert">
          {error}
        </p>
        <Link className="button secondary" to="/pedidos">
          Volver a mis pedidos
        </Link>
      </div>
    );
  return order ? <InvitationForm key={order.id} order={order} /> : <Loading />;
}

export default function InvitationForm({ order }: { order?: Order }) {
  const { user, profile } = useSession();
  const draftId = user!.uid + (order ? ":order:" + order.id : "");
  const [initial] = useState(() => loadDraft(draftId));
  const [step, setStep] = useState(initial?.step || 0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [help, setHelp] = useState(false),
    [saved, setSaved] = useState(false),
    [submitted, setSubmitted] = useState<{ code: string; id: string } | null>(
      null,
    );
  const titleRef = useRef<HTMLHeadingElement>(null);
  const completed = useRef(false),
    stepRef = useRef(step);
  stepRef.current = step;
  const form = useForm<Invitation>({
    resolver: zodResolver(invitationSchema),
    defaultValues: initial?.data ||
      order?.details || {
        ...emptyInvitation,
        customerName: profile?.name || user?.displayName || "",
      },
    mode: "onTouched",
  });
  const {
    register,
    control,
    watch,
    trigger,
    setValue,
    handleSubmit,
    formState: { errors },
  } = form;
  const values = watch();
  const sponsors = useFieldArray({ control, name: "sponsors" });
  useEffect(() => {
    const persist = () => {
      if (!completed.current)
        setSaved(saveDraft(draftId, form.getValues(), stepRef.current));
    };
    const subscription = watch(persist);
    window.addEventListener("pagehide", persist);
    const hidden = () => {
      if (document.visibilityState === "hidden") persist();
    };
    document.addEventListener("visibilitychange", hidden);
    persist();
    return () => {
      subscription.unsubscribe();
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", hidden);
      persist();
    };
  }, [draftId, form, watch]);
  useEffect(() => {
    if (!completed.current)
      setSaved(saveDraft(draftId, form.getValues(), step));
  }, [step, draftId, form]);
  async function next() {
    setError("");
    if (!(await trigger(stepFields[step], { shouldFocus: true }))) return;
    setBusy(true);
    try {
      setStep(step + 1);
      titleRef.current?.focus();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function submit(data: Invitation) {
    setError("");
    if (!navigator.onLine) {
      setError(
        "Necesitas conexión para enviar. Tu borrador sigue guardado en este dispositivo.",
      );
      return;
    }
    setBusy(true);
    try {
      let result;
      if (order) {
        await updateClientOrder(order.id, data);
        result = { id: order.id, code: order.code };
      } else result = await createOrder(data);
      completed.current = true;
      clearDraft(draftId);
      setSubmitted(result);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function invalid() {
    const fields = Object.keys(form.formState.errors);
    const first = stepFields.findIndex((group) =>
      group.some((field) => fields.includes(field.split(".")[0])),
    );
    if (first >= 0) setStep(first);
    setError("Revisa los campos señalados antes de enviar.");
  }
  function Field({
    name,
    label,
    placeholder,
    type = "text",
    optional = false,
    className = "",
  }: {
    name: FieldPath<Invitation>;
    label: string;
    placeholder?: string;
    type?: string;
    optional?: boolean;
    className?: string;
  }) {
    // Field is rendered through a stable helper below to preserve input focus.
    return (
      <label className={className}>
        {label}
        {optional && <span className="optional">Opcional</span>}
        <input
          type={type}
          placeholder={placeholder}
          {...register(name, { valueAsNumber: type === "number" })}
          aria-invalid={!!errors[name as keyof Invitation]}
        />
        {errors[name as keyof Invitation] && (
          <span className="field-error">
            {String(
              errors[name as keyof Invitation]?.message || "Revisa este campo.",
            )}
          </span>
        )}
      </label>
    );
  }
  // Invoke the helper as a render function so React does not remount fields on each keystroke.
  const field = (
    name: FieldPath<Invitation>,
    label: string,
    placeholder?: string,
    type = "text",
    optional = false,
    className = "",
  ) => Field({ name, label, placeholder, type, optional, className });
  if (submitted)
    return (
      <div className="success-page">
        <div className="success-icon">
          <CheckCheck size={42} />
        </div>
        <span className="eyebrow">
          {order ? "CAMBIOS GUARDADOS" : "EL PRIMER PASO ESTÁ HECHO"}
        </span>
        <h1>
          {order ? (
            <>
              Tu invitación
              <br />
              <em>está actualizada.</em>
            </>
          ) : (
            <>
              Tu gran día
              <br />
              <em>ya tiene un comienzo.</em>
            </>
          )}
        </h1>
        <p>
          {order
            ? "Guardamos tus cambios y avisamos a todos los administradores para que los revisen."
            : "Recibimos tu pedido. El equipo revisará los detalles y confirmará la cantidad y el precio."}
        </p>
        <div className="success-ticket">
          <span>Número de pedido</span>
          <strong>{submitted.code}</strong>
          <small>{values.quantity} invitaciones solicitadas</small>
        </div>
        <Link to="/pedidos" className="button primary">
          Ver mi pedido
        </Link>
      </div>
    );
  return (
    <>
      <div className="page-top form-heading">
        <div>
          <span className="eyebrow">
            <span className="tiny-line" />{" "}
            {order ? `EDITANDO ${order.code}` : "HECHO PARA TU GRAN DÍA"}
          </span>
          <h1>
            {order ? (
              <>
                Cada detalle
                <br />
                <em>como tú lo quieres.</em>
              </>
            ) : (
              <>
                Un gran logro.
                <br />
                <em>Una gran invitación.</em>
              </>
            )}
          </h1>
          <p className="page-description">
            Tú pones la historia. Nosotros la convertimos en una invitación.
          </p>
        </div>
        <button
          className="button subtle how-button"
          onClick={() => setHelp(true)}
        >
          <CircleHelp size={17} />
          Cómo funciona
        </button>
      </div>
      <div className="form-layout">
        <div className="form-column">
          <div className="stepper" aria-label="Progreso del formulario">
            {steps.map((s, i) => (
              <button
                type="button"
                key={s.name}
                className={
                  "step " +
                  (step === i ? "current" : step > i ? "complete" : "")
                }
                disabled={i > step}
                onClick={() => setStep(i)}
                aria-current={i === step ? "step" : undefined}
              >
                <span className="step-number">
                  {i < step ? <Check size={14} /> : i + 1}
                </span>
                <span className="step-label">{s.short}</span>
                {i < 3 && <span className="step-connector" />}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (step < 3) void next();
            }}
            noValidate
          >
            <div className="card form-card">
              <div className="form-section-title">
                <span className="section-icon">
                  {(() => {
                    const Icon = steps[step].icon;
                    return <Icon size={22} strokeWidth={1.6} />;
                  })()}
                </span>
                <div>
                  <p className="section-kicker">PASO {step + 1} DE 4</p>
                  <h2 ref={titleRef} tabIndex={-1}>
                    {steps[step].name}
                  </h2>
                </div>
                <span className="step-count">
                  0{step + 1}
                  <span>/04</span>
                </span>
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={step}
                  initial={{ opacity: 0, y: 9 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="form-body"
                >
                  {step === 0 && (
                    <>
                      <p className="section-description">
                        Empecemos por las personas detrás de este gran momento.
                      </p>
                      <div className="form-grid">
                        {field(
                          "customerName",
                          "Tu nombre y apellido",
                          "Persona que realiza el pedido",
                        )}
                        {field(
                          "phone",
                          "Celular de contacto",
                          "Ej. 70012345",
                          "tel",
                        )}
                      </div>
                      <div className="form-divider">
                        <span>LA PERSONA QUE CELEBRAMOS</span>
                      </div>
                      <div className="form-grid">
                        {field(
                          "graduate",
                          "Nombre del graduado o graduada",
                          "Tal como aparecerá en la invitación",
                          "text",
                          false,
                          "span-2",
                        )}
                        {field(
                          "father",
                          "Nombre del padre",
                          "Nombre completo",
                          "text",
                          true,
                        )}
                        {field(
                          "mother",
                          "Nombre de la madre",
                          "Nombre completo",
                          "text",
                          true,
                        )}
                      </div>
                      <div className="inline-tip">
                        <Sparkles size={16} />
                        <p>
                          Revisa las tildes y los apellidos. Cada detalle
                          cuenta.
                        </p>
                      </div>
                    </>
                  )}
                  {step === 1 && (
                    <>
                      <p className="section-description">
                        El lugar y la hora donde empieza un nuevo capítulo.
                      </p>
                      <div className="form-grid">
                        {field(
                          "school",
                          "Unidad educativa",
                          "Nombre del colegio o institución",
                          "text",
                          false,
                          "span-2",
                        )}
                        {field(
                          "eventDate",
                          "Fecha del acto",
                          undefined,
                          "date",
                        )}
                        {field("eventTime", "Hora", undefined, "time")}
                        {field(
                          "venue",
                          "Lugar del acto",
                          "Ej. Teatro municipal",
                          "text",
                          false,
                          "span-2",
                        )}
                        {field(
                          "address",
                          "Dirección",
                          "Avenida, calle y número",
                          "text",
                          false,
                          "span-2",
                        )}
                        {field("city", "Ciudad", "Ej. La Paz")}
                        {field("year", "Promoción", "2026", "number")}
                      </div>
                    </>
                  )}
                  {step === 2 && (
                    <>
                      <p className="section-description">
                        Agrega a quienes acompañarán este día especial.
                      </p>
                      <label className="toggle-card">
                        <span>
                          <strong>¿Habrá recepción?</strong>
                          <small>
                            Incluye el lugar de la celebración después del acto.
                          </small>
                        </span>
                        <input
                          type="checkbox"
                          className="switch"
                          {...register("reception")}
                        />
                      </label>
                      {values.reception && (
                        <div className="form-grid reception-fields">
                          {field(
                            "receptionVenue",
                            "Lugar de la recepción",
                            "Nombre del salón",
                            "text",
                            false,
                            "span-2",
                          )}
                          {field(
                            "receptionAddress",
                            "Dirección de la recepción",
                            "Dirección completa",
                            "text",
                            false,
                            "span-2",
                          )}
                        </div>
                      )}
                      <div className="form-divider">
                        <span>
                          PADRINOS <i>Opcional</i>
                        </span>
                      </div>
                      <p className="section-description">
                        De torta, graduación, amplificación… tú eliges.
                      </p>
                      <div className="sponsors">
                        {sponsors.fields.map((s, i) => (
                          <div className="sponsor-row" key={s.id}>
                            <label>
                              Tipo de padrino
                              <input
                                {...register(`sponsors.${i}.type`)}
                                placeholder="Ej. Torta"
                                maxLength={60}
                              />
                              {errors.sponsors?.[i]?.type && (
                                <span className="field-error">
                                  {errors.sponsors[i].type?.message}
                                </span>
                              )}
                            </label>
                            <label>
                              Nombre completo
                              <input
                                {...register(`sponsors.${i}.name`)}
                                placeholder="Nombre y apellido"
                                maxLength={160}
                              />
                              {errors.sponsors?.[i]?.name && (
                                <span className="field-error">
                                  {errors.sponsors[i].name?.message}
                                </span>
                              )}
                            </label>
                            <button
                              className="icon-button remove-sponsor"
                              type="button"
                              onClick={() => sponsors.remove(i)}
                              aria-label={"Quitar padrino " + (i + 1)}
                            >
                              <Trash2 size={17} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="button dashed full"
                        disabled={sponsors.fields.length >= 7}
                        onClick={() => sponsors.append({ type: "", name: "" })}
                      >
                        <Plus size={17} />
                        Agregar padrino
                      </button>
                    </>
                  )}
                  {step === 3 && (
                    <>
                      <p className="section-description">
                        Ya casi está. Elige la cantidad y revisa tus datos.
                      </p>
                      <label className="standalone-label">
                        ¿Cuántas invitaciones necesitas?
                      </label>
                      <div
                        className="quantity-options"
                        role="radiogroup"
                        aria-label="Cantidad de invitaciones"
                      >
                        {[50, 100, 200].map((q) => (
                          <label
                            key={q}
                            className={
                              "radio-card " +
                              (values.quantity === q ? "selected" : "")
                            }
                          >
                            <input
                              type="radio"
                              name="quantity-choice"
                              checked={values.quantity === q}
                              onChange={() =>
                                setValue("quantity", q, {
                                  shouldValidate: true,
                                })
                              }
                            />
                            <span className="radio-circle" />
                            <strong>{q}</strong>
                            <span>invitaciones</span>
                            {q === 100 && <small>La más elegida</small>}
                          </label>
                        ))}
                      </div>
                      <div className="quantity-custom">
                        <span>Otra cantidad</span>
                        <div>
                          <button
                            type="button"
                            aria-label="Reducir cantidad"
                            className="icon-button"
                            onClick={() =>
                              setValue(
                                "quantity",
                                Math.max(1, values.quantity - 10),
                              )
                            }
                          >
                            <Minus size={16} />
                          </button>
                          <input
                            aria-label="Cantidad de invitaciones"
                            type="number"
                            min={1}
                            max={10000}
                            {...register("quantity", { valueAsNumber: true })}
                          />
                          <button
                            type="button"
                            aria-label="Aumentar cantidad"
                            className="icon-button"
                            onClick={() =>
                              setValue(
                                "quantity",
                                Math.min(10000, values.quantity + 10),
                              )
                            }
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      </div>
                      {errors.quantity && (
                        <p className="field-error">{errors.quantity.message}</p>
                      )}
                      <label>
                        ¿Algo más que debamos saber?
                        <span className="optional">Opcional</span>
                        <textarea
                          {...register("notes")}
                          rows={3}
                          maxLength={1500}
                          placeholder="Una indicación especial, una idea, un detalle…"
                        />
                      </label>
                      <div className="review-box">
                        <div>
                          <CheckCheck size={17} />
                          <strong>Un último vistazo</strong>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setStep(0)}
                          >
                            Editar
                          </button>
                        </div>
                        <dl>
                          <dt>Solicitante</dt>
                          <dd>
                            {values.customerName} · {values.phone}
                          </dd>
                          <dt>Graduado/a</dt>
                          <dd>{values.graduate}</dd>
                          <dt>Graduación</dt>
                          <dd>
                            {values.school} · {values.city}
                          </dd>
                          <dt>Fecha y hora</dt>
                          <dd>
                            {values.eventDate} · {values.eventTime}
                          </dd>
                          <dt>Lugar</dt>
                          <dd>
                            {values.venue} · {values.address}
                          </dd>
                          {values.reception && (
                            <>
                              <dt>Recepción</dt>
                              <dd>
                                {values.receptionVenue} ·{" "}
                                {values.receptionAddress}
                              </dd>
                            </>
                          )}
                          <dt>Padrinos</dt>
                          <dd>{values.sponsors?.length || "Sin padrinos"}</dd>
                        </dl>
                      </div>
                      <div className="info-note">
                        <CircleHelp size={19} />
                        <p>
                          La cantidad y el precio se confirmarán al revisar tu
                          pedido. Aquí no se realiza ningún cobro.
                        </p>
                      </div>
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
              {error && (
                <p className="error-box" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <span className="required-note">
                  {step === 0
                    ? "* Los nombres de los padres son opcionales."
                    : step === 3
                      ? "Al guardar, el equipo recibe tu información."
                      : "Tu borrador se guarda en este dispositivo."}
                </span>
                <div>
                  {step > 0 && (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={busy}
                      onClick={() => setStep(step - 1)}
                    >
                      <ChevronLeft size={16} />
                      Atrás
                    </button>
                  )}
                  {step < 3 ? (
                    <button
                      key="continue"
                      type="button"
                      className="button primary"
                      disabled={busy}
                      onClick={next}
                    >
                      {busy ? <span className="spinner" /> : null}Continuar
                    </button>
                  ) : (
                    <button
                      key="send"
                      type="button"
                      className="button primary"
                      disabled={busy}
                      onClick={handleSubmit(submit, invalid)}
                    >
                      {busy ? (
                        <span className="spinner" />
                      ) : (
                        <Check size={17} />
                      )}
                      {order ? "Guardar cambios y avisar" : "Enviar mi pedido"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </form>
          <p className="draft-note">
            <Save size={13} />
            {saved
              ? "Borrador guardado en este dispositivo"
              : "No pudimos guardar el borrador en este navegador"}
            <span>Acceso mediante tu nombre y apellido</span>
          </p>
        </div>
        <aside className="preview-column">
          <div className="preview-header">
            <span>
              <span className="live-dot" /> TU INVITACIÓN, PASO A PASO
            </span>
            <span>Vista previa</span>
          </div>
          <div className="invitation-scene">
            <div className="scene-orbit orbit-one" />
            <div className="scene-orbit orbit-two" />
            <span className="scene-sparkle one">✧</span>
            <span className="scene-sparkle two">✦</span>
            <div className="back-paper" />
            <InvitationPaper data={values} />
            <span className="scene-tag">
              <Sparkles size={13} />
              Un recuerdo para siempre
            </span>
          </div>
          <p className="preview-caption">
            Una pequeña idea de lo que viene.
            <br />
            <strong>El diseño final se coordina con nuestro equipo.</strong>
          </p>
          <div className="mini-promise">
            <span>
              <LockKeyhole size={17} />
            </span>
            <div>
              <strong>Cada detalle, en buenas manos.</strong>
              <p>
                Recibimos tu información y la revisamos contigo antes de
                producir.
              </p>
            </div>
          </div>
        </aside>
      </div>
      <Onboarding open={help} onOpenChange={setHelp} />
    </>
  );
}
