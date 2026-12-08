import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Download,
  Expand,
  ImageOff,
  ImagePlus,
  Pencil,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
} from "lucide-react";
import { useSession, useToast } from "./context";
import { errorMessage, watchOrders } from "./services";
import type { Order } from "./model";
import { Empty, Loading } from "./ui";
import type { DesignTemplate } from "./design-model";
import { designError, loadDesignAsset, watchDesigns } from "./design-services";
import { downloadDesignPng, printDesign } from "./design-render";
import { watchOrderArtwork, type OrderArtwork } from "./artwork-services";
import {
  generateInvitationAlternatives,
  saveGeneratedAlternative,
  watchOrderGenerations,
  type GenerationAlternative,
  type GenerationResult,
} from "./generation-services";
import { missingInvitationFields } from "../functions/src/invitation-data.js";
import DesignImageViewer from "./DesignImageViewer";
import "./designs.css";

function useAsset(path: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    path: string;
    url: string;
    blob: Blob | null;
    error: string;
  }>({ path: "", url: "", blob: null, error: "" });
  useEffect(() => {
    let active = true,
      url = "";
    setState({ path, url: "", blob: null, error: "" });
    if (path)
      loadDesignAsset(path)
        .then((blob) => {
          if (!active) return;
          url = URL.createObjectURL(blob);
          setState({ path, url, blob, error: "" });
        })
        .catch((error) => {
          if (active)
            setState({ path, url: "", blob: null, error: designError(error) });
        });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, attempt]);
  return {
    ...(state.path === path ? state : { path, url: "", blob: null, error: "" }),
    retry: () => setAttempt((value) => value + 1),
  };
}

function useCanvas(path: string, blob: Blob | null, url: string) {
  const [state, setState] = useState<{
    path: string;
    canvas: HTMLCanvasElement | null;
    error: string;
  }>({ path: "", canvas: null, error: "" });
  useEffect(() => {
    let active = true;
    let image: ImageBitmap | HTMLImageElement | null = null;
    setState({ path, canvas: null, error: "" });
    if (blob && url)
      void (async () => {
        try {
          image =
            typeof createImageBitmap === "function"
              ? await createImageBitmap(blob)
              : await new Promise<HTMLImageElement>((resolve, reject) => {
                  const element = new Image();
                  element.onload = () => resolve(element);
                  element.onerror = () =>
                    reject(new Error("No se pudo abrir la imagen."));
                  element.src = url;
                });
          if (!active) return;
          const canvas = document.createElement("canvas");
          canvas.width =
            image instanceof HTMLImageElement
              ? image.naturalWidth
              : image.width;
          canvas.height =
            image instanceof HTMLImageElement
              ? image.naturalHeight
              : image.height;
          const context = canvas.getContext("2d");
          if (!context || !canvas.width || !canvas.height)
            throw new Error(
              "No se pudo preparar la imagen para descargar o imprimir.",
            );
          context.drawImage(image, 0, 0);
          setState({ path, canvas, error: "" });
        } catch (error) {
          if (active)
            setState({ path, canvas: null, error: errorMessage(error) });
        } finally {
          if (image && "close" in image) image.close();
        }
      })();
    return () => {
      active = false;
    };
  }, [path, blob, url]);
  return state.path === path ? state : { path, canvas: null, error: "" };
}

function ImageThumbnail({ path, name }: { path: string; name: string }) {
  const asset = useAsset(path);
  return (
    <span className="studio-thumbnail">
      {asset.url ? (
        <img src={asset.url} alt={name} loading="lazy" />
      ) : asset.error ? (
        <ImageOff size={28} aria-hidden="true" />
      ) : (
        <ImagePlus size={28} aria-hidden="true" />
      )}
    </span>
  );
}
function sameOrderVersion(
  order: Order,
  image: Pick<GenerationResult, "clientRevision" | "confirmedQuantity">,
) {
  return (
    image.clientRevision === (order.clientRevision || 0) &&
    image.confirmedQuantity ===
      (order.confirmedQuantity ?? order.requestedQuantity)
  );
}
function mergeResults(
  current: GenerationResult[],
  incoming: GenerationResult[],
) {
  const map = new Map(current.map((item) => [item.generationId, item]));
  incoming.forEach((item) => {
    const previous = map.get(item.generationId);
    map.set(item.generationId, {
      ...item,
      createdAt: item.createdAt ?? previous?.createdAt,
    });
  });
  return [...map.values()].sort(
    (a, b) =>
      (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) ||
      (b.createdAt?.nanoseconds || 0) - (a.createdAt?.nanoseconds || 0),
  );
}
function newestArtwork(
  current: OrderArtwork | null,
  incoming: OrderArtwork | null,
) {
  if (!current || !incoming || current.orderId !== incoming.orderId)
    return incoming;
  const comparison =
    (current.createdAt?.seconds || 0) - (incoming.createdAt?.seconds || 0) ||
    (current.createdAt?.nanoseconds || 0) -
      (incoming.createdAt?.nanoseconds || 0);
  return comparison > 0 ? current : incoming;
}
function generationLabel(result: GenerationResult, index: number) {
  const date = result.createdAt?.seconds
    ? new Date(result.createdAt.seconds * 1000).toLocaleString("es-BO", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : `Generación ${index + 1}`;
  return `${result.designName} · ${date}`;
}
function generationError(error: unknown) {
  if ((error as { code?: string })?.code === "functions/deadline-exceeded")
    return "La creación tardó más de lo esperado. Revisa el historial antes de volver a generar.";
  return errorMessage(error);
}

export default function OrderDesignStudio() {
  const { user } = useSession();
  const toast = useToast();
  const { id: orderId = "" } = useParams<{ id: string }>();
  const [designs, setDesigns] = useState<DesignTemplate[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [designsLoaded, setDesignsLoaded] = useState(false);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [designErrorText, setDesignErrorText] = useState("");
  const [orderError, setOrderError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [artworkError, setArtworkError] = useState("");
  const [error, setError] = useState("");
  const [designId, setDesignId] = useState("");
  const [showPicker, setShowPicker] = useState(true);
  const [adjustments, setAdjustments] = useState("");
  const [generationState, setGenerationState] = useState<{
    orderId: string;
    items: GenerationResult[];
  }>({ orderId: "", items: [] });
  const [generationId, setGenerationId] = useState("");
  const [alternativeId, setAlternativeId] = useState("");
  const [artwork, setArtwork] = useState<OrderArtwork | null>(null);
  const [view, setView] = useState<"generate" | "saved">("generate");
  const [busy, setBusy] = useState<"generate" | "save" | "">("");
  const [viewer, setViewer] = useState<"alternatives" | "saved" | null>(null);
  const [viewerId, setViewerId] = useState("");
  const mounted = useRef(true),
    operation = useRef(0),
    locked = useRef(false),
    interacted = useRef(false),
    restored = useRef(false);
  const resultsSection = useRef<HTMLElement>(null);
  const order = orders.find((item) => item.id === orderId);
  const availableDesigns = designs.filter((item) => !item.deleting);
  const design = availableDesigns.find((item) => item.id === designId);
  const generations =
    generationState.orderId === orderId ? generationState.items : [];
  const result = generations.find((item) => item.generationId === generationId);
  const alternative = result?.alternatives.find(
    (item) => item.id === alternativeId,
  );
  const currentArtwork = artwork?.orderId === orderId ? artwork : null;
  const missing = order ? missingInvitationFields(order.details) : [];
  const staleResult = !!(
    order &&
    result &&
    (missing.length || !sameOrderVersion(order, result))
  );
  const staleArtwork = !!(
    order &&
    currentArtwork &&
    (missing.length || !sameOrderVersion(order, currentArtwork))
  );
  const displayPath =
    view === "saved" ? currentArtwork?.path || "" : alternative?.path || "";
  const displayAsset = useAsset(displayPath);
  const displayCanvas = useCanvas(
    displayPath,
    displayAsset.blob,
    displayAsset.url,
  );
  const staleDisplay = view === "saved" ? staleArtwork : staleResult;
  const printInfo =
    view === "saved" && currentArtwork
      ? {
          name: currentArtwork.designName,
          printWidthMm: currentArtwork.printWidthMm,
          printHeightMm: currentArtwork.printHeightMm,
        }
      : result
        ? {
            name: result.designName,
            printWidthMm: result.printWidthMm,
            printHeightMm: result.printHeightMm,
          }
        : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current++;
    };
  }, []);
  useEffect(() => {
    operation.current++;
    locked.current = false;
    interacted.current = false;
    restored.current = false;
    setBusy("");
    setGenerationState({ orderId, items: [] });
    setGenerationId("");
    setAlternativeId("");
    setDesignId("");
    setShowPicker(true);
    setArtwork(null);
    setView("generate");
    setViewer(null);
    setAdjustments("");
    setError("");
  }, [orderId]);
  useEffect(
    () =>
      watchDesigns(
        (items) => {
          setDesigns(items);
          setDesignsLoaded(true);
          setDesignErrorText("");
        },
        (failure) => {
          setDesignErrorText(designError(failure));
          setDesignsLoaded(true);
        },
      ),
    [],
  );
  useEffect(() => {
    if (!user) return;
    return watchOrders(
      user.uid,
      true,
      (items) => {
        setOrders(items);
        setOrdersLoaded(true);
        setOrderError("");
      },
      (failure) => {
        setOrderError(errorMessage(failure));
        setOrdersLoaded(true);
      },
    );
  }, [user?.uid]);
  useEffect(() => {
    setHistoryError("");
    if (!orderId || orderId.includes("/")) return;
    return watchOrderGenerations(
      orderId,
      (items) => {
        setGenerationState((current) => ({
          orderId,
          items: mergeResults(
            current.orderId === orderId ? current.items : [],
            items,
          ),
        }));
        setHistoryError("");
        if (!restored.current && !interacted.current && items.length) {
          restored.current = true;
          const latest = mergeResults([], items)[0];
          setGenerationId(latest.generationId);
          setAlternativeId(latest.alternatives[0]?.id || "");
          setDesignId(latest.designId);
          setShowPicker(false);
        }
      },
      (failure) => setHistoryError(errorMessage(failure)),
    );
  }, [orderId]);
  useEffect(() => {
    setArtworkError("");
    if (!orderId || orderId.includes("/")) return;
    return watchOrderArtwork(
      orderId,
      (value) => {
        setArtwork((current) => newestArtwork(current, value));
        setArtworkError("");
        if (value && !interacted.current) setView("saved");
      },
      (failure) => setArtworkError(errorMessage(failure)),
    );
  }, [orderId]);
  useEffect(() => {
    if (!busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guard = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>("a[href]")
          : null;
      if (
        !link ||
        link.hasAttribute("download") ||
        (link.target && link.target !== "_self")
      )
        return;
      const destination = new URL(link.href, window.location.href);
      if (
        destination.origin !== location.origin ||
        destination.href === location.href
      )
        return;
      if (
        !window.confirm(
          busy === "generate"
            ? "Se están creando imágenes. ¿Salir del pedido?"
            : "Se está guardando la imagen final. ¿Salir del pedido?",
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", guard, true);
    };
  }, [busy]);

  function selectDesign(next: DesignTemplate) {
    interacted.current = true;
    setDesignId(next.id);
    setShowPicker(false);
    setGenerationId("");
    setAlternativeId("");
    setError("");
  }
  function selectGeneration(id: string) {
    if (locked.current) return;
    interacted.current = true;
    const next = generations.find((item) => item.generationId === id);
    if (!next) return;
    setGenerationId(id);
    setAlternativeId(next.alternatives[0]?.id || "");
    setDesignId(next.designId);
    setShowPicker(false);
    setView("generate");
    setError("");
  }
  async function generate() {
    if (!order || !design || locked.current || missing.length) return;
    interacted.current = true;
    locked.current = true;
    const version = ++operation.current;
    setBusy("generate");
    setError("");
    try {
      const generated = await generateInvitationAlternatives(
        structuredClone(order),
        structuredClone(design),
        adjustments.trim(),
      );
      if (!mounted.current || version !== operation.current) return;
      setGenerationState((current) => ({
        orderId,
        items: mergeResults(current.orderId === orderId ? current.items : [], [
          generated,
        ]),
      }));
      setGenerationId(generated.generationId);
      setAlternativeId(generated.alternatives[0]?.id || "");
      setView("generate");
      toast("Las tres alternativas están listas. Revisa y elige una.");
      requestAnimationFrame(() =>
        resultsSection.current?.scrollIntoView({
          block: "start",
          behavior: "smooth",
        }),
      );
    } catch (failure) {
      if (mounted.current && version === operation.current)
        setError(generationError(failure));
    } finally {
      if (version === operation.current) {
        locked.current = false;
        if (mounted.current) setBusy("");
      }
    }
  }
  async function saveFinal() {
    if (!order || !result || !alternative || staleResult || locked.current)
      return;
    interacted.current = true;
    locked.current = true;
    const version = ++operation.current;
    setBusy("save");
    setError("");
    try {
      const saved = await saveGeneratedAlternative(
        structuredClone(order),
        result,
        alternative,
      );
      if (!mounted.current || version !== operation.current) return;
      setArtwork((current) => newestArtwork(current, saved));
      setView("saved");
      toast("Imagen final guardada en este pedido.");
    } catch (failure) {
      if (mounted.current && version === operation.current)
        setError(generationError(failure));
    } finally {
      if (version === operation.current) {
        locked.current = false;
        if (mounted.current) setBusy("");
      }
    }
  }
  function alternativeTemplate(
    item: GenerationAlternative,
    index: number,
  ): DesignTemplate {
    return {
      id: item.id,
      name: `Alternativa ${index + 1} · ${order?.customerName || "Invitación"}`,
      width: item.width,
      height: item.height,
      printWidthMm: result?.printWidthMm || 210,
      printHeightMm: result?.printHeightMm || 297,
      originalPath: item.path,
      backgroundPath: "",
      fontAssets: [],
      regions: [],
      createdBy: "",
    };
  }
  const viewerDesigns: DesignTemplate[] =
    viewer === "alternatives" && result
      ? result.alternatives.map(alternativeTemplate)
      : viewer === "saved" && currentArtwork
        ? [
            {
              id: "saved-artwork",
              name: `Imagen final · ${order?.customerName || "Invitación"}`,
              width: 1,
              height: 1,
              printWidthMm: currentArtwork.printWidthMm,
              printHeightMm: currentArtwork.printHeightMm,
              originalPath: currentArtwork.path,
              backgroundPath: "",
              fontAssets: [],
              regions: [],
              createdBy: currentArtwork.createdBy,
            },
          ]
        : [];
  const editLink = `/admin?pedido=${encodeURIComponent(orderId)}&editar=1`;

  if (!ordersLoaded) return <Loading />;
  if (!order)
    return (
      <Empty
        title="No se encontró este pedido"
        text={
          orderError || "Regresa a Pedidos para seleccionar una invitación."
        }
      >
        <Link to="/admin" className="button secondary">
          Volver a Pedidos
        </Link>
      </Empty>
    );
  return (
    <div className="design-page studio-page">
      <div className="page-heading design-heading">
        <div>
          <h1>Imagen final</h1>
          <p>
            {order.customerName} · {order.code}
          </p>
        </div>
        <div className="design-actions">
          <Link
            className="icon-button studio-edit-client"
            to={editLink}
            title="Editar datos del cliente"
            aria-label="Editar datos del cliente"
          >
            <Pencil size={20} />
          </Link>
          <Link
            className="button secondary"
            to={`/admin?pedido=${encodeURIComponent(orderId)}`}
          >
            <ArrowLeft size={18} /> Volver al pedido
          </Link>
        </div>
      </div>
      {missing.length > 0 && (
        <section
          className="studio-missing"
          role="alert"
          aria-labelledby="studio-missing-title"
        >
          <div>
            <h2 id="studio-missing-title">Falta completar datos del pedido</h2>
            <p>Completa estos datos antes de reemplazar o imprimir:</p>
            <ul>
              {missing.map((item) => (
                <li key={item.field}>{item.label}</li>
              ))}
            </ul>
          </div>
          <Link className="button primary" to={editLink}>
            <Pencil size={18} /> Completar datos
          </Link>
        </section>
      )}
      <div className="studio-tabs" role="group" aria-label="Imagen del pedido">
        <button
          type="button"
          className={
            view === "generate" ? "button primary" : "button secondary"
          }
          aria-pressed={view === "generate"}
          disabled={!!busy}
          onClick={() => {
            interacted.current = true;
            setView("generate");
          }}
        >
          Crear alternativas
        </button>
        <button
          type="button"
          className={view === "saved" ? "button primary" : "button secondary"}
          aria-pressed={view === "saved"}
          disabled={!!busy}
          onClick={() => {
            interacted.current = true;
            setView("saved");
          }}
        >
          Imagen guardada
        </button>
      </div>
      {[orderError, designErrorText, historyError, artworkError, error]
        .filter(Boolean)
        .map((message, index) => (
          <p className="error-box" role="alert" key={index}>
            {message}
          </p>
        ))}
      {busy && (
        <div
          className="design-busy studio-progress"
          role="status"
          aria-live="polite"
        >
          <span className="spinner" />
          <div>
            <strong>
              {busy === "generate"
                ? "Creando tres alternativas…"
                : "Guardando imagen final…"}
            </strong>
            <p>
              {busy === "generate"
                ? "Puede tardar unos minutos. Las alternativas aparecerán aquí cuando estén listas."
                : "Espera la confirmación antes de salir."}
            </p>
          </div>
        </div>
      )}
      {view === "generate" ? (
        <>
          <section
            className="studio-section"
            aria-labelledby="studio-design-title"
          >
            <div className="studio-section-heading">
              <h2 id="studio-design-title">1. Selecciona un diseño</h2>
              {!showPicker && (
                <button
                  type="button"
                  className="button secondary small"
                  disabled={!!busy}
                  onClick={() => {
                    interacted.current = true;
                    setShowPicker(true);
                  }}
                >
                  Cambiar diseño
                </button>
              )}
            </div>
            {showPicker ? (
              !designsLoaded ? (
                <Loading />
              ) : !availableDesigns.length ? (
                <Empty
                  icon={ImagePlus}
                  title="No hay diseños disponibles"
                  text="Sube las imágenes originales a la biblioteca y vuelve a este pedido."
                >
                  <Link className="button secondary" to="/admin/disenos">
                    Ir a Diseños
                  </Link>
                </Empty>
              ) : (
                <div className="studio-design-grid">
                  {availableDesigns.map((item) => (
                    <button
                      type="button"
                      className={
                        "studio-design-card" +
                        (designId === item.id ? " selected" : "")
                      }
                      aria-pressed={designId === item.id}
                      key={item.id}
                      disabled={!!busy}
                      onClick={() => selectDesign(item)}
                    >
                      <ImageThumbnail
                        path={item.originalPath}
                        name={item.name}
                      />
                      <strong>{item.name}</strong>
                      {designId === item.id && (
                        <Check
                          className="studio-selected-check"
                          size={22}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ))}
                </div>
              )
            ) : design ? (
              <div className="studio-chosen-design">
                <ImageThumbnail path={design.originalPath} name={design.name} />
                <div>
                  <strong>{design.name}</strong>
                  <p>
                    Se usará esta imagen como base para las tres alternativas.
                  </p>
                </div>
              </div>
            ) : !designsLoaded ? (
              <Loading />
            ) : (
              <p className="design-warning">
                El diseño de esta generación ya no está disponible. Selecciona
                otro para crear nuevas alternativas.
              </p>
            )}
            <label className="studio-adjustments" htmlFor="studio-adjustments">
              <span>
                Indicaciones para el ajuste <small>Opcional</small>
              </span>
              <textarea
                id="studio-adjustments"
                rows={3}
                maxLength={1000}
                value={adjustments}
                disabled={!!busy}
                placeholder="Ej. Mover el nombre al centro o quitar una frase decorativa."
                onChange={(event) => {
                  interacted.current = true;
                  setAdjustments(event.target.value);
                }}
              />
            </label>
            <div className="studio-generate-actions">
              <p>La imagen se adaptará con los datos de este pedido.</p>
              <button
                type="button"
                className="button primary"
                disabled={!!busy || !design || !!missing.length}
                onClick={() => void generate()}
              >
                <RefreshCw size={19} /> Reemplazar datos
              </button>
            </div>
          </section>
          <section
            className="studio-section"
            ref={resultsSection}
            aria-labelledby="studio-results-title"
          >
            <div className="studio-section-heading">
              <h2 id="studio-results-title">2. Elige una alternativa</h2>
            </div>
            {generations.length > 0 && (
              <label className="studio-history" htmlFor="studio-generation">
                <span>Generaciones guardadas</span>
                <select
                  id="studio-generation"
                  value={generationId}
                  disabled={!!busy}
                  onChange={(event) => selectGeneration(event.target.value)}
                >
                  {!result && (
                    <option value="">Selecciona una generación</option>
                  )}
                  {generations.map((item, index) => (
                    <option value={item.generationId} key={item.generationId}>
                      {generationLabel(item, index)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {result ? (
              <>
                {staleResult && (
                  <p className="design-warning" role="alert">
                    {missing.length
                      ? "Completa los datos pendientes y vuelve a reemplazar los datos para obtener alternativas actualizadas."
                      : "Los datos o la cantidad del pedido cambiaron. Vuelve a reemplazar los datos antes de guardar o imprimir estas imágenes."}
                  </p>
                )}
                <div
                  className="studio-alternatives"
                  role="group"
                  aria-label="Alternativas de invitación"
                >
                  {result.alternatives.map((item, index) => (
                    <button
                      type="button"
                      className={
                        "studio-alternative" +
                        (alternativeId === item.id ? " selected" : "")
                      }
                      key={item.id}
                      aria-pressed={alternativeId === item.id}
                      disabled={!!busy}
                      onClick={() => {
                        interacted.current = true;
                        setAlternativeId(item.id);
                      }}
                    >
                      <ImageThumbnail
                        path={item.path}
                        name={`Alternativa ${index + 1}`}
                      />
                      <span>
                        <strong>Alternativa {index + 1}</strong>
                        {alternativeId === item.id && (
                          <Check size={20} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="studio-empty-results">
                Selecciona un diseño y pulsa Reemplazar datos para recibir tres
                alternativas.
              </p>
            )}
          </section>
        </>
      ) : !currentArtwork ? (
        <Empty
          icon={ImagePlus}
          title="Todavía no hay una imagen final"
          text="Crea tres alternativas y guarda la que elijas en este pedido."
        >
          <button
            type="button"
            className="button primary"
            onClick={() => {
              interacted.current = true;
              setView("generate");
            }}
          >
            Crear alternativas
          </button>
        </Empty>
      ) : (
        <section className="studio-section">
          <h2>Imagen final guardada</h2>
          <p className="design-hint">
            Diseño: {currentArtwork.designName}. La imagen permanece disponible
            al volver a este pedido.
          </p>
          {staleArtwork && (
            <p className="design-warning" role="alert">
              Los datos del pedido están incompletos o cambiaron después de
              guardar esta imagen. Completa los datos y crea nuevas alternativas
              antes de imprimir.
            </p>
          )}
        </section>
      )}
      {displayPath && (
        <section
          className="design-output studio-output"
          aria-labelledby="studio-preview-title"
        >
          <div className="studio-section-heading">
            <h2 id="studio-preview-title">
              {view === "saved"
                ? "Vista de la imagen guardada"
                : "Revisa la alternativa elegida"}
            </h2>
            <button
              type="button"
              className="button secondary small"
              disabled={!displayAsset.url || !!busy}
              onClick={() => {
                setViewer(view === "saved" ? "saved" : "alternatives");
                setViewerId(view === "saved" ? "saved-artwork" : alternativeId);
              }}
            >
              <Expand size={18} /> Ampliar
            </button>
          </div>
          {displayAsset.error || displayCanvas.error ? (
            <div className="studio-image-error">
              <p className="error-box" role="alert">
                {displayAsset.error || displayCanvas.error}
              </p>
              <button
                type="button"
                className="button secondary"
                onClick={displayAsset.retry}
              >
                <RotateCcw size={18} /> Volver a cargar imagen
              </button>
            </div>
          ) : displayAsset.url ? (
            <button
              type="button"
              className="studio-large-preview"
              aria-label="Ampliar invitación"
              onClick={() => {
                setViewer(view === "saved" ? "saved" : "alternatives");
                setViewerId(view === "saved" ? "saved-artwork" : alternativeId);
              }}
            >
              <img
                src={displayAsset.url}
                alt={
                  view === "saved"
                    ? `Imagen final de ${order.customerName}`
                    : `Alternativa elegida de ${order.customerName}`
                }
              />
            </button>
          ) : (
            <Loading />
          )}
          <p className="studio-review-note">
            Revisa nombres, fechas y textos antes de imprimir.
          </p>
          <div className="design-actions">
            {view === "generate" && (
              <button
                type="button"
                className="button primary"
                disabled={!!busy || staleResult || !alternative}
                onClick={() => void saveFinal()}
              >
                <Save size={18} /> Guardar imagen final
              </button>
            )}
            <button
              type="button"
              className="button secondary"
              disabled={!!busy || staleDisplay || !displayCanvas.canvas}
              onClick={() =>
                displayCanvas.canvas &&
                void downloadDesignPng(
                  displayCanvas.canvas,
                  `${order.code}.png`,
                ).catch((failure) => setError(errorMessage(failure)))
              }
            >
              <Download size={18} /> Descargar PNG
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={
                !!busy || staleDisplay || !displayCanvas.canvas || !printInfo
              }
              onClick={() =>
                displayCanvas.canvas &&
                printInfo &&
                void printDesign(displayCanvas.canvas, printInfo).catch(
                  (failure) => setError(errorMessage(failure)),
                )
              }
            >
              <Printer size={18} /> Imprimir / Guardar PDF
            </button>
          </div>
        </section>
      )}
      {viewer && (
        <DesignImageViewer
          designs={viewerDesigns}
          selectedId={viewerId}
          onSelect={(id) => {
            setViewerId(id);
            if (viewer === "alternatives") setAlternativeId(id);
          }}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}
