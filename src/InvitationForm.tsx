import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  useFieldArray,
  useForm,
  type FieldErrors,
  type FieldPath,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Flower2,
  GraduationCap,
  Minus,
  Plus,
  Save,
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
  adminInvitationSchema,
  updateAdminOrderDetails,
  updateClientOrder,
} from "./services";
import {
  clearDraft,
  loadDraft,
  loadDraftView,
  saveDraft,
  saveDraftView,
  type DraftMode,
} from "./draft";
import { Loading, Onboarding } from "./ui";
import { resolveReception } from "../functions/src/reception-data.js";

const steps = [
  { name: "Datos personales", short: "Personal", icon: Users },
  { name: "Lugar y fecha", short: "Evento", icon: GraduationCap },
  { name: "Recepción y padrinos", short: "Detalles", icon: Flower2 },
  { name: "Cantidad e indicaciones", short: "Cantidad", icon: ClipboardList },
];
const stepFields: FieldPath<Invitation>[][] = [
  ["customerName", "phone", "graduate", "father", "mother"],
  ["school", "eventDate", "eventTime", "venue", "address", "city", "year"],
  [
    "reception",
    "receptionSamePlace",
    "receptionVenue",
    "receptionAddress",
    "sponsors",
  ],
  ["quantity", "notes"],
];

function copyInvitation(data: Invitation): Invitation {
  // Preserve an absent legacy flag; loading a form must not change its data.
  return {
    ...data,
    sponsors: data.sponsors.map((sponsor) => ({ ...sponsor })),
  };
}
function sameInvitation(left: Invitation, right: Invitation) {
  return (Object.keys(emptyInvitation) as (keyof Invitation)[]).every((key) =>
    key === "sponsors"
      ? left.sponsors.length === right.sponsors.length &&
        left.sponsors.every(
          (sponsor, index) =>
            sponsor.type === right.sponsors[index].type &&
            sponsor.name === right.sponsors[index].name,
        )
      : key === "receptionSamePlace"
        ? resolveReception({ ...left, reception: true }).samePlace ===
          resolveReception({ ...right, reception: true }).samePlace
        : Object.is(left[key], right[key]),
  );
}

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
          throw new Error("Solo puedes editar tu propia invitación.");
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
        <Link className="button secondary" to="/nuevo">
          Volver al formulario
        </Link>
      </div>
    );
  return order ? <InvitationForm key={order.id} order={order} /> : <Loading />;
}

export default function InvitationForm({
  order,
  adminEdit = false,
  onSaved,
}: {
  order?: Order;
  adminEdit?: boolean;
  onSaved?: () => void;
}) {
  const { user, profile } = useSession();
  const uid = user!.uid;
  const draftOwner = adminEdit ? uid + ":admin" : uid;
  const [savedId, setSavedId] = useState(order?.id || null);
  const draftId = draftOwner + (savedId ? ":order:" + savedId : "");
  const [initial] = useState(() => {
    const baseline = copyInvitation(
      order?.details || {
        ...emptyInvitation,
        customerName: profile?.name || user?.displayName || "",
        phone: profile?.phone || "",
      },
    );
    const exactDraft = loadDraft(draftId);
    const draft = exactDraft || (!adminEdit && order ? loadDraft(uid) : null);
    const source = draft ? (exactDraft ? draftId : uid) : null;
    const dirty = !!draft && !sameInvitation(draft.data, baseline);
    const view =
      loadDraftView(draftId) ||
      (source && source !== draftId ? loadDraftView(source) : null) ||
      draft;
    return {
      baseline,
      draft,
      source,
      dirty,
      view,
      data: dirty && draft ? draft.data : baseline,
      conflict:
        !!order && dirty && draft?.baseRevision !== (order.clientRevision || 0),
    };
  });
  const [step, setStep] = useState(initial.view?.step || 0),
    [mode, setMode] = useState<DraftMode>(
      adminEdit ? "full" : initial.view?.mode || "full",
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [draftConflict, setDraftConflict] = useState(initial.conflict),
    [serverConflict, setServerConflict] = useState(false),
    [help, setHelp] = useState(false),
    [saved, setSaved] = useState<boolean | null>(initial.dirty ? true : null),
    [submitted, setSubmitted] = useState<{
      code: string;
      edited: boolean;
    } | null>(null);
  const [code, setCode] = useState(order?.code || "");
  const formElement = useRef<HTMLFormElement>(null),
    successStatus = useRef<HTMLDivElement>(null),
    headings = useRef<Array<HTMLHeadingElement | null>>([]),
    baseline = useRef(copyInvitation(initial.baseline)),
    previousValues = useRef(copyInvitation(initial.data)),
    dirty = useRef(initial.dirty),
    sourceDraft = useRef(initial.source),
    conflict = useRef(initial.conflict),
    suppressChanges = useRef(false),
    baseRevision = useRef<number | null>(
      order ? order.clientRevision || 0 : null,
    ),
    submitting = useRef(false),
    stepRef = useRef(step),
    modeRef = useRef(mode);
  stepRef.current = step;
  modeRef.current = mode;
  const form = useForm<Invitation>({
    resolver: zodResolver(adminEdit ? adminInvitationSchema : invitationSchema),
    defaultValues: initial.data,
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
  const reception = resolveReception(values);
  const sponsors = useFieldArray({ control, name: "sponsors" });

  function chooseReceptionPlace(samePlace: boolean) {
    setValue("receptionSamePlace", samePlace, {
      shouldDirty: true,
      shouldValidate: true,
    });
    if (samePlace) form.clearErrors(["receptionVenue", "receptionAddress"]);
  }

  useEffect(() => {
    if (!submitted) return;
    const frame = requestAnimationFrame(() => {
      successStatus.current?.focus({ preventScroll: true });
      successStatus.current?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [submitted]);

  function persistCurrent() {
    saveDraftView(draftId, stepRef.current, modeRef.current);
    if (dirty.current && !conflict.current)
      setSaved(
        saveDraft(
          draftId,
          form.getValues(),
          stepRef.current,
          undefined,
          modeRef.current,
          baseRevision.current,
        ),
      );
  }
  function clearPendingDrafts() {
    clearDraft(draftId);
    if (sourceDraft.current && sourceDraft.current !== draftId)
      clearDraft(sourceDraft.current);
    sourceDraft.current = null;
  }
  useEffect(() => {
    const observeChange = () => {
      const current = form.getValues();
      // An old order may describe the shared place with text instead of a flag.
      // Keep that intent when a person changes the general location, even if
      // the retained reception address no longer matches the new address.
      if (
        !suppressChanges.current &&
        !conflict.current &&
        current.receptionSamePlace === undefined &&
        (current.venue !== previousValues.current.venue ||
          current.address !== previousValues.current.address) &&
        resolveReception({ ...previousValues.current, reception: true })
          .samePlace
      ) {
        setValue("receptionSamePlace", true, { shouldDirty: true });
        return;
      }
      if (
        suppressChanges.current ||
        conflict.current ||
        sameInvitation(current, previousValues.current)
      )
        return;
      previousValues.current = copyInvitation(current);
      dirty.current = !sameInvitation(current, baseline.current);
      setSubmitted(null);
      if (dirty.current) persistCurrent();
      else {
        clearPendingDrafts();
        setSaved(null);
      }
    };
    const subscription = watch(observeChange);
    const pageHide = () => persistCurrent();
    const hidden = () => {
      if (document.visibilityState === "hidden") persistCurrent();
    };
    window.addEventListener("pagehide", pageHide);
    document.addEventListener("visibilitychange", hidden);
    // Matching data is already in Firestore. Do not keep a local baseline that
    // could mask another device's later edits.
    if (initial.draft && !initial.dirty && initial.source)
      clearDraft(initial.source);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener("pagehide", pageHide);
      document.removeEventListener("visibilitychange", hidden);
      persistCurrent();
    };
  }, [draftId, form, watch]);
  useEffect(() => {
    persistCurrent();
  }, [step, mode, draftId, form]);

  function goToStep(nextStep: number) {
    stepRef.current = nextStep;
    setStep(nextStep);
    persistCurrent();
    requestAnimationFrame(() => {
      headings.current[nextStep]?.focus();
      headings.current[nextStep]?.scrollIntoView({ block: "start" });
    });
  }
  function chooseMode(nextMode: DraftMode) {
    modeRef.current = nextMode;
    setMode(nextMode);
    persistCurrent();
  }
  function useSavedData() {
    if (!order) return;
    suppressChanges.current = true;
    baseline.current = copyInvitation(order.details);
    previousValues.current = copyInvitation(order.details);
    dirty.current = false;
    baseRevision.current = order.clientRevision || 0;
    form.reset(order.details);
    clearPendingDrafts();
    suppressChanges.current = false;
    conflict.current = false;
    setDraftConflict(false);
    setSaved(null);
    setError("");
  }
  function recoverDraft() {
    baseRevision.current = order?.clientRevision || 0;
    conflict.current = false;
    setDraftConflict(false);
    previousValues.current = copyInvitation(form.getValues());
    dirty.current = !sameInvitation(form.getValues(), baseline.current);
    const stored = saveDraft(
      draftId,
      form.getValues(),
      stepRef.current,
      undefined,
      modeRef.current,
      baseRevision.current,
    );
    setSaved(stored);
    if (stored && sourceDraft.current && sourceDraft.current !== draftId) {
      clearDraft(sourceDraft.current);
      sourceDraft.current = draftId;
    }
  }
  async function next() {
    setError("");
    if (await trigger(stepFields[step], { shouldFocus: true }))
      goToStep(Math.min(3, step + 1));
  }
  async function submit(data: Invitation) {
    if (submitting.current || conflict.current || serverConflict) return;
    if (savedId && !dirty.current) return;
    setError("");
    if (!navigator.onLine) {
      setError(
        "Necesitas conexión para enviar. Puedes continuar editando el borrador en este dispositivo.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const editing = !!savedId;
      let result: { id: string; code: string; revision: number };
      if (savedId) {
        const revision = await (
          adminEdit ? updateAdminOrderDetails : updateClientOrder
        )(savedId, data, baseRevision.current ?? 0);
        result = { id: savedId, code, revision };
      } else {
        if (adminEdit)
          throw new Error(
            "Selecciona un pedido existente para editar sus datos.",
          );
        result = await createOrder(data);
      }
      baseRevision.current = result.revision;
      baseline.current = copyInvitation(form.getValues());
      previousValues.current = copyInvitation(form.getValues());
      dirty.current = false;
      clearPendingDrafts();
      const nextDraftId = draftOwner + ":order:" + result.id;
      saveDraftView(nextDraftId, stepRef.current, modeRef.current);
      setSavedId(result.id);
      setCode(result.code);
      setSaved(null);
      setSubmitted({ code: result.code, edited: editing });
      onSaved?.();
    } catch (e) {
      setError(errorMessage(e));
      if (
        ["invita/conflict", "invita/already-submitted"].includes(
          (e as { code?: string }).code || "",
        )
      )
        setServerConflict(true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function invalid(validationErrors: FieldErrors<Invitation>) {
    const firstStep = stepFields.findIndex((group) =>
      group.some((name) => name in validationErrors),
    );
    let firstName =
      firstStep >= 0
        ? stepFields[firstStep].find((name) => name in validationErrors)
        : undefined;
    if (firstName === "sponsors") {
      const row = values.sponsors.findIndex(
        (_, index) => validationErrors.sponsors?.[index],
      );
      if (row >= 0)
        firstName = `sponsors.${row}.${validationErrors.sponsors?.[row]?.type ? "type" : "name"}`;
    }
    if (mode === "steps" && firstStep >= 0) setStep(firstStep);
    setError("Revisa los campos señalados antes de enviar.");
    if (firstName)
      requestAnimationFrame(() => {
        form.setFocus(firstName);
        formElement.current
          ?.querySelector<HTMLElement>(`[name="${firstName}"]`)
          ?.scrollIntoView({ block: "center" });
      });
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (draftConflict || serverConflict) {
      event.preventDefault();
      return;
    }
    if (mode === "steps" && step < 3) {
      event.preventDefault();
      void next();
    } else void handleSubmit(submit, invalid)(event);
  }
  const field = (
    name: keyof Omit<
      Invitation,
      "sponsors" | "reception" | "receptionSamePlace"
    >,
    label: string,
    placeholder?: string,
    type = "text",
    optional = false,
    className = "",
  ) => {
    const message = errors[name]?.message;
    const id = "invita-" + name;
    const pending =
      !!order &&
      (name === "address" || name === "city" || name === "receptionAddress") &&
      (adminEdit || !order.details[name].trim()) &&
      !String(values[name] ?? "").trim();
    const describedBy =
      [message ? id + "-error" : "", pending ? id + "-pending" : ""]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <label className={className} htmlFor={id}>
        <span id={id + "-label"}>{label}</span>
        {optional && <span className="optional">Opcional</span>}
        <input
          id={id}
          type={type}
          placeholder={placeholder}
          required={
            !optional &&
            !(
              adminEdit &&
              ["address", "city", "receptionAddress"].includes(name)
            )
          }
          autoComplete={
            name === "customerName"
              ? "name"
              : name === "phone"
                ? "tel"
                : undefined
          }
          inputMode={
            type === "number" ? "numeric" : type === "tel" ? "tel" : undefined
          }
          min={name === "year" ? 2020 : undefined}
          max={name === "year" ? 2100 : undefined}
          {...register(name, { valueAsNumber: type === "number" })}
          aria-invalid={!!message}
          aria-labelledby={id + "-label"}
          aria-describedby={describedBy}
        />
        {message && (
          <span id={id + "-error"} className="field-error">
            {message}
          </span>
        )}
        {pending && (
          <small id={id + "-pending"} className="field-hint">
            Pendiente: falta completar este dato.
          </small>
        )}
      </label>
    );
  };

  function sectionBody(index: number) {
    if (index === 0)
      return (
        <>
          <div className="form-grid">
            {field(
              "customerName",
              "Nombre y apellido del solicitante",
              "Persona que realiza el pedido",
            )}
            {field("phone", "Celular de contacto", "Ej. 70012345", "tel")}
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
          <p className="field-hint">
            Revisa la escritura, las tildes y los apellidos.
          </p>
        </>
      );
    if (index === 1)
      return (
        <div className="form-grid">
          {field(
            "school",
            "Unidad educativa",
            "Nombre del colegio o institución",
            "text",
            false,
            "span-2",
          )}
          {field("eventDate", "Fecha", undefined, "date")}
          {field("eventTime", "Hora", undefined, "time")}
          {field("venue", "Lugar", "Nombre del lugar", "text", false, "span-2")}
          {field(
            "address",
            "Dirección",
            "Avenida, calle y número",
            "text",
            false,
            "span-2",
          )}
          {field("city", "Ciudad", "Ej. La Paz")}
          {field("year", "Año de promoción", "2026", "number")}
        </div>
      );
    if (index === 2)
      return (
        <>
          <label className="toggle-card" htmlFor="invita-reception">
            <span>
              <strong>Incluir recepción</strong>
              <small>Actívala solo si deseas indicar una recepción.</small>
            </span>
            <input
              id="invita-reception"
              type="checkbox"
              className="switch"
              {...register("reception", {
                onChange: (event) => {
                  const current = form.getValues();
                  if (
                    event.target.checked &&
                    current.receptionSamePlace === undefined &&
                    !current.receptionVenue.trim() &&
                    !current.receptionAddress.trim()
                  ) {
                    setValue("receptionSamePlace", true, { shouldDirty: true });
                  }
                  if (
                    !event.target.checked ||
                    resolveReception(form.getValues()).samePlace
                  )
                    form.clearErrors(["receptionVenue", "receptionAddress"]);
                },
              })}
            />
          </label>
          {values.reception && (
            <>
              <fieldset className="reception-place-options">
                <legend>¿Dónde será la recepción?</legend>
                <label
                  className={
                    "reception-place-card" +
                    (reception.samePlace ? " selected" : "")
                  }
                >
                  <input
                    type="radio"
                    name="receptionSamePlace"
                    value="same"
                    checked={reception.samePlace}
                    onChange={() => chooseReceptionPlace(true)}
                  />
                  <span>En el mismo lugar</span>
                </label>
                <label
                  className={
                    "reception-place-card" +
                    (!reception.samePlace ? " selected" : "")
                  }
                >
                  <input
                    type="radio"
                    name="receptionSamePlace"
                    value="other"
                    checked={!reception.samePlace}
                    onChange={() => chooseReceptionPlace(false)}
                  />
                  <span>En otro lugar</span>
                </label>
              </fieldset>
              {reception.samePlace ? (
                <div className="reception-place-summary">
                  <p>La recepción será en el mismo lugar de la graduación.</p>
                  {(reception.venue || reception.address) && (
                    <dl>
                      {reception.venue && (
                        <>
                          <dt>Lugar</dt>
                          <dd>{reception.venue}</dd>
                        </>
                      )}
                      {reception.address && (
                        <>
                          <dt>Dirección</dt>
                          <dd>{reception.address}</dd>
                        </>
                      )}
                    </dl>
                  )}
                </div>
              ) : (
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
            </>
          )}
          <div className="form-divider">
            <span>
              Padrinos <i>Opcional</i>
            </span>
          </div>
          <p className="section-description">
            Completa solo los padrinos que correspondan. Puedes agregar hasta
            siete.
          </p>
          <div className="sponsors">
            {sponsors.fields.map((sponsor, index) => (
              <div className="sponsor-row" key={sponsor.id}>
                <label htmlFor={`invita-sponsor-type-${index}`}>
                  <span id={`sponsor-type-label-${index}`}>
                    Tipo de padrino
                  </span>
                  <input
                    id={`invita-sponsor-type-${index}`}
                    {...register(`sponsors.${index}.type`)}
                    placeholder="Ej. Torta"
                    maxLength={60}
                    aria-invalid={!!errors.sponsors?.[index]?.type}
                    aria-labelledby={`sponsor-type-label-${index}`}
                    aria-describedby={
                      errors.sponsors?.[index]?.type
                        ? `sponsor-type-error-${index}`
                        : undefined
                    }
                  />
                  {errors.sponsors?.[index]?.type && (
                    <span
                      id={`sponsor-type-error-${index}`}
                      className="field-error"
                    >
                      {errors.sponsors[index].type?.message}
                    </span>
                  )}
                </label>
                <label htmlFor={`invita-sponsor-name-${index}`}>
                  <span id={`sponsor-name-label-${index}`}>
                    Nombre completo del padrino
                  </span>
                  <input
                    id={`invita-sponsor-name-${index}`}
                    {...register(`sponsors.${index}.name`)}
                    placeholder="Nombre y apellido"
                    maxLength={160}
                    aria-invalid={!!errors.sponsors?.[index]?.name}
                    aria-labelledby={`sponsor-name-label-${index}`}
                    aria-describedby={
                      errors.sponsors?.[index]?.name
                        ? `sponsor-name-error-${index}`
                        : undefined
                    }
                  />
                  {errors.sponsors?.[index]?.name && (
                    <span
                      id={`sponsor-name-error-${index}`}
                      className="field-error"
                    >
                      {errors.sponsors[index].name?.message}
                    </span>
                  )}
                </label>
                <button
                  type="button"
                  className="icon-button remove-sponsor"
                  onClick={() => sponsors.remove(index)}
                  aria-label={`Quitar padrino ${index + 1}`}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="button dashed full"
            disabled={sponsors.fields.length >= 7 || busy}
            onClick={() => sponsors.append({ type: "", name: "" })}
          >
            <Plus size={18} />
            Agregar padrino
          </button>
        </>
      );
    return (
      <>
        <label className="standalone-label" htmlFor="invita-quantity">
          Cantidad solicitada de invitaciones
        </label>
        <div
          className="quantity-options"
          role="radiogroup"
          aria-label="Cantidades sugeridas"
        >
          {[50, 100, 200].map((quantity) => (
            <label
              key={quantity}
              className={
                "radio-card " + (values.quantity === quantity ? "selected" : "")
              }
            >
              <input
                type="radio"
                name="quantity-choice"
                checked={values.quantity === quantity}
                onChange={() =>
                  setValue("quantity", quantity, {
                    shouldValidate: true,
                    shouldDirty: true,
                  })
                }
              />
              <span className="radio-circle" />
              <strong>{quantity}</strong>
              <span>invitaciones</span>
            </label>
          ))}
        </div>
        <div className="quantity-custom">
          <span>Escribe la cantidad que necesitas</span>
          <div>
            <button
              type="button"
              className="icon-button"
              aria-label="Reducir cantidad"
              onClick={() =>
                setValue(
                  "quantity",
                  Math.max(1, (Number(values.quantity) || 1) - 10),
                  { shouldValidate: true, shouldDirty: true },
                )
              }
            >
              <Minus size={18} />
            </button>
            <input
              id="invita-quantity"
              type="number"
              inputMode="numeric"
              min={1}
              max={10000}
              required
              {...register("quantity", { valueAsNumber: true })}
              aria-invalid={!!errors.quantity}
              aria-describedby={
                errors.quantity ? "quantity-error" : "quantity-hint"
              }
            />
            <button
              type="button"
              className="icon-button"
              aria-label="Aumentar cantidad"
              onClick={() =>
                setValue(
                  "quantity",
                  Math.min(10000, (Number(values.quantity) || 0) + 10),
                  { shouldValidate: true, shouldDirty: true },
                )
              }
            >
              <Plus size={18} />
            </button>
          </div>
        </div>
        {errors.quantity && (
          <p id="quantity-error" className="field-error">
            {errors.quantity.message}
          </p>
        )}
        <p id="quantity-hint" className="field-hint">
          El equipo confirmará la cantidad y el precio.
        </p>
        <label htmlFor="invita-notes">
          <span id="invita-notes-label">Indicaciones adicionales</span>{" "}
          <span className="optional">Opcional</span>
          <textarea
            id="invita-notes"
            {...register("notes")}
            rows={3}
            maxLength={1500}
            placeholder="Escribe cualquier indicación para el equipo"
            aria-invalid={!!errors.notes}
            aria-labelledby="invita-notes-label"
            aria-describedby={errors.notes ? "notes-error" : undefined}
          />
          {errors.notes && (
            <span id="notes-error" className="field-error">
              {errors.notes.message}
            </span>
          )}
        </label>
      </>
    );
  }

  return (
    <>
      <div className="page-top form-heading">
        <div>
          <h1>Datos de la invitación</h1>
          <p className="page-description">
            {adminEdit
              ? "Corrige los datos del pedido. Las direcciones y la ciudad pueden quedar pendientes; los pagos se conservan."
              : "Completa los datos tal como deben aparecer."}
          </p>
          {code && (
            <p className="form-order-code">
              Código: <strong>{code}</strong>
            </p>
          )}
        </div>
        <button
          type="button"
          className="button subtle how-button"
          onClick={() => setHelp(true)}
        >
          <CircleHelp size={19} />
          Cómo llenar
        </button>
      </div>
      <div className="form-workspace">
        {draftConflict && (
          <div className="draft-conflict info-note" role="alert">
            <div>
              <strong>Elige qué datos quieres continuar editando.</strong>
              <p>
                Tienes un borrador local distinto de la invitación guardada. Los
                datos pudieron cambiar desde otro dispositivo. Conservaremos tu
                borrador hasta que elijas una opción.
              </p>
              <div className="actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={useSavedData}
                >
                  Usar datos guardados
                </button>
                <button
                  type="button"
                  className="button primary"
                  onClick={recoverDraft}
                >
                  Recuperar mi borrador
                </button>
              </div>
              <p className="field-hint">
                Recuperar el borrador permite enviarlo sobre la versión guardada
                cuando pulses Guardar cambios y avisar.
              </p>
            </div>
          </div>
        )}
        <div
          className="form-mode-switch segmented"
          role="group"
          aria-label="Vista del formulario"
        >
          <button
            type="button"
            disabled={busy || draftConflict}
            className={mode === "full" ? "active" : ""}
            aria-pressed={mode === "full"}
            onClick={() => chooseMode("full")}
          >
            Formulario completo
          </button>
          <button
            type="button"
            disabled={busy || draftConflict}
            className={mode === "steps" ? "active" : ""}
            aria-pressed={mode === "steps"}
            onClick={() => chooseMode("steps")}
          >
            Por pasos
          </button>
        </div>
        {mode === "steps" && (
          <nav className="stepper" aria-label="Progreso del formulario">
            {steps.map((section, index) => (
              <button
                type="button"
                key={section.name}
                className={
                  "step " +
                  (step === index ? "current" : step > index ? "complete" : "")
                }
                disabled={busy || draftConflict || index > step}
                onClick={() => goToStep(index)}
                aria-current={index === step ? "step" : undefined}
              >
                <span className="step-number">
                  {index < step ? <Check size={16} /> : index + 1}
                </span>
                <span className="step-label">{section.short}</span>
                {index < 3 && <span className="step-connector" />}
              </button>
            ))}
          </nav>
        )}
        <form
          ref={formElement}
          className={"invitation-form form-mode-" + mode}
          onSubmit={onSubmit}
          noValidate
          aria-busy={busy}
        >
          <fieldset className="form-fields" disabled={busy || draftConflict}>
            {steps.map((section, index) => {
              if (mode === "steps" && index !== step) return null;
              const Icon = section.icon;
              return (
                <section
                  key={section.name}
                  className="card form-card form-section"
                  aria-labelledby={`invita-section-${index}`}
                >
                  <div className="form-section-title">
                    <span className="section-icon">
                      <Icon size={24} />
                    </span>
                    <div>
                      <p className="section-kicker">
                        {mode === "steps"
                          ? `PASO ${index + 1} DE 4`
                          : `SECCIÓN ${index + 1}`}
                      </p>
                      <h2
                        id={`invita-section-${index}`}
                        tabIndex={-1}
                        ref={(node) => {
                          headings.current[index] = node;
                        }}
                      >
                        {section.name}
                      </h2>
                    </div>
                    <span className="step-count">
                      0{index + 1}
                      <span>/04</span>
                    </span>
                  </div>
                  <div className="form-body">{sectionBody(index)}</div>
                </section>
              );
            })}
          </fieldset>
          {error && (
            <div className="error-box" role="alert">
              <p>{error}</p>
              {serverConflict && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => window.location.reload()}
                >
                  Volver a cargar
                </button>
              )}
            </div>
          )}
          <div className="form-actions">
            <span className="required-note">
              {mode === "steps" && step < 3
                ? "Tu borrador se guarda en este dispositivo."
                : "Al enviar, el equipo recibe tus datos."}
            </span>
            <div>
              {mode === "steps" && step > 0 && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || draftConflict}
                  onClick={() => goToStep(step - 1)}
                >
                  <ChevronLeft size={18} />
                  Atrás
                </button>
              )}
              <button
                type="submit"
                className="button primary"
                disabled={
                  busy ||
                  draftConflict ||
                  serverConflict ||
                  (!!savedId &&
                    !dirty.current &&
                    (mode === "full" || step === 3))
                }
              >
                {busy ? (
                  <span className="spinner" />
                ) : mode === "steps" && step < 3 ? (
                  <ChevronRight size={18} />
                ) : (
                  <Check size={18} />
                )}
                {mode === "steps" && step < 3
                  ? "Continuar"
                  : savedId
                    ? "Guardar cambios y avisar"
                    : "Enviar invitación"}
              </button>
            </div>
          </div>
        </form>
        {submitted && (
          <div
            className="form-success"
            role="status"
            tabIndex={-1}
            ref={successStatus}
          >
            <Check size={20} />
            <p>
              <strong>
                {submitted.edited
                  ? "Cambios guardados."
                  : "Invitación enviada."}
              </strong>{" "}
              Código {submitted.code}.{" "}
              {submitted.edited
                ? "El equipo recibió el aviso de actualización."
                : "El equipo recibió tus datos."}{" "}
              Puedes continuar editando aquí.
            </p>
          </div>
        )}
        <p className="draft-note" role="status">
          <Save size={15} />
          {saved === null
            ? "Sin cambios pendientes en este dispositivo."
            : saved
              ? "Borrador guardado en este dispositivo."
              : "No pudimos guardar el borrador en este navegador."}
        </p>
      </div>
      <Onboarding open={help} onOpenChange={setHelp} />
    </>
  );
}
