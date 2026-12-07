import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  ImagePlus,
  Plus,
  Printer,
  Save,
  ScanText,
  Trash2,
  X,
} from "lucide-react";
import { useSession, useToast } from "./context";
import { watchOrders } from "./services";
import type { Order } from "./model";
import { Empty, Loading, Sheet } from "./ui";
import {
  designFields,
  designSchema,
  newTextRegion,
  resolveRegionText,
  type DesignTemplate,
  type TextRegion,
} from "./design-model";
import {
  analyzeDesign,
  designError,
  loadDesignAsset,
  saveDesign,
  uploadDesignAsset,
  watchDesigns,
} from "./design-services";
import { downloadDesignPng, printDesign, renderDesign } from "./design-render";
import {
  saveOrderArtwork,
  watchOrderArtwork,
  type OrderArtwork,
} from "./artwork-services";
import "./designs.css";

async function imageSize(file: Blob) {
  const image = await createImageBitmap(file);
  const size = { width: image.width, height: image.height };
  image.close();
  if (
    size.width > 20000 ||
    size.height > 20000 ||
    size.width * size.height > 40_000_000
  )
    throw new Error(
      "La imagen es demasiado grande. Usa hasta 40 megapíxeles y 20 000 px por lado.",
    );
  return size;
}
function useAsset(path: string) {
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
          url = URL.createObjectURL(blob);
          if (active) setState({ path, url, blob, error: "" });
          else URL.revokeObjectURL(url);
        })
        .catch((e) => {
          if (active)
            setState({ path, url: "", blob: null, error: designError(e) });
        });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return state.path === path ? state : { path, url: "", blob: null, error: "" };
}
function DesignCard({
  design,
  open,
}: {
  design: DesignTemplate;
  open: () => void;
}) {
  const asset = useAsset(design.backgroundPath || design.originalPath);
  return (
    <button className="design-card" onClick={open}>
      <div className="design-thumbnail">
        {asset.url ? (
          <img src={asset.url} alt="" loading="lazy" />
        ) : (
          <ImagePlus size={30} />
        )}
      </div>
      <strong>{design.name}</strong>
      <span>
        {design.regions.length} zonas de texto · {design.printWidthMm} ×{" "}
        {design.printHeightMm} mm
      </span>
    </button>
  );
}
export default function OrderDesignStudio() {
  const { user } = useSession(),
    toast = useToast();
  const { id: orderId = "" } = useParams<{ id: string }>();
  const [designs, setDesigns] = useState<DesignTemplate[]>([]),
    [orders, setOrders] = useState<Order[]>([]),
    [loaded, setLoaded] = useState(false),
    [ordersLoaded, setOrdersLoaded] = useState(false);
  const [design, setDesign] = useState<DesignTemplate | null>(null),
    [isNew, setIsNew] = useState(false),
    [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState("");
  const [view, setView] = useState<"prepare" | "final">("prepare"),
    [artwork, setArtwork] = useState<OrderArtwork | null>(null),
    [savedCanvas, setSavedCanvas] = useState<{
      path: string;
      canvas: HTMLCanvasElement;
    } | null>(null),
    [unsavedOutput, setUnsavedOutput] = useState(false);
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [help, setHelp] = useState(false),
    [analyzeConfirm, setAnalyzeConfirm] = useState(false);
  const [output, setOutput] = useState<{
    canvas: HTMLCanvasElement;
    url: string;
    warnings: string[];
    orderSnapshot: Order;
    designSnapshot: DesignTemplate;
  } | null>(null);
  const backgroundRef = useRef<HTMLInputElement>(null),
    fontRef = useRef<HTMLInputElement>(null);
  const stage = useRef<HTMLDivElement>(null),
    drag = useRef<{
      x: number;
      y: number;
      left: number;
      top: number;
      id: string;
    } | null>(null);
  const generation = useRef(0);
  const asset = useAsset(design?.backgroundPath || design?.originalPath || "");
  const savedAsset = useAsset(artwork?.path || "");
  const order = orders.find((o) => o.id === orderId),
    region = design?.regions.find((r) => r.id === selected);
  useEffect(
    () =>
      watchDesigns(
        (v) => {
          setDesigns(v);
          setLoaded(true);
        },
        (e) => {
          setError(designError(e));
          setLoaded(true);
        },
      ),
    [],
  );
  useEffect(() => {
    if (user)
      return watchOrders(
        user.uid,
        true,
        (rows) => {
          setOrders(rows);
          setOrdersLoaded(true);
        },
        (e) => {
          setError(designError(e));
          setOrdersLoaded(true);
        },
      );
  }, [user?.uid]);
  useEffect(() => {
    let first = true;
    setArtwork(null);
    if (!orderId || orderId.includes("/")) return;
    return watchOrderArtwork(
      orderId,
      (value) => {
        setArtwork(value);
        if (first && value) setView("final");
        first = false;
      },
      (e) => setError(designError(e)),
    );
  }, [orderId]);
  useEffect(() => {
    let active = true;
    setSavedCanvas(null);
    if (savedAsset.blob)
      void createImageBitmap(savedAsset.blob)
        .then((bitmap) => {
          if (!active) {
            bitmap.close();
            return;
          }
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d");
          if (!context) {
            bitmap.close();
            throw new Error("No se pudo abrir la imagen final.");
          }
          context.drawImage(bitmap, 0, 0);
          bitmap.close();
          setSavedCanvas({ path: savedAsset.path, canvas });
        })
        .catch((e) => {
          if (active) setError(designError(e));
        });
    return () => {
      active = false;
    };
  }, [savedAsset.blob]);
  useEffect(() => {
    if (!dirty && !unsavedOutput) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    const guard = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.("a[href]");
      if (!link || event.defaultPrevented) return;
      const href = link.getAttribute("href") || "";
      if (
        href.startsWith("#") &&
        href !== window.location.hash &&
        !window.confirm(
          "Hay cambios o una imagen final sin guardar. ¿Salir del pedido?",
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guard, true);
    };
  }, [dirty, unsavedOutput]);
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url);
    },
    [output],
  );
  useEffect(() => {
    generation.current++;
    setOutput(null);
    setUnsavedOutput(false);
  }, [
    orderId,
    order?.clientRevision,
    order?.updatedAt?.seconds,
    order?.confirmedQuantity,
  ]);
  function change(values: Partial<DesignTemplate>) {
    generation.current++;
    setDesign((d) => (d ? { ...d, ...values } : d));
    setDirty(true);
    setOutput(null);
    setUnsavedOutput(false);
  }
  function changeRegion(values: Partial<TextRegion>) {
    if (!design || !region) return;
    change({
      regions: design.regions.map((r) =>
        r.id === region.id ? { ...r, ...values } : r,
      ),
    });
  }
  function open(d: DesignTemplate) {
    setDesign(structuredClone(d));
    setIsNew(false);
    setDirty(false);
    setError("");
    setSelected(d.regions[0]?.id || "");
    setOutput(null);
    setUnsavedOutput(false);
  }
  function leave() {
    if (
      (dirty || unsavedOutput) &&
      !window.confirm("Hay cambios sin guardar. ¿Elegir otro diseño?")
    )
      return;
    setDesign(null);
    setDirty(false);
    setOutput(null);
    setUnsavedOutput(false);
    setError("");
  }
  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(designError(e));
    } finally {
      setBusy("");
    }
  }
  async function save() {
    if (!design) return;
    await run("Guardando…", async () => {
      const saved = await saveDesign(design, isNew);
      setDesign(saved);
      setIsNew(false);
      setDirty(false);
      toast("Diseño guardado para todos los administradores.");
    });
  }
  async function detect() {
    if (!design) return;
    setAnalyzeConfirm(false);
    await run("Analizando textos con IA…", async () => {
      const regions = await analyzeDesign(design.id);
      change({ regions });
      setSelected(regions[0]?.id || "");
      toast(
        regions.length
          ? "Zonas detectadas. Revisa los datos, la fuente y las posiciones antes de guardar."
          : "No se detectaron textos variables. Puedes agregar zonas manualmente.",
      );
    });
  }
  async function addBackground(file?: File) {
    if (!design || !file) return;
    await run("Subiendo fondo…", async () => {
      const size = await imageSize(file);
      if (size.width !== design.width || size.height !== design.height)
        throw new Error(
          "El fondo debe tener las mismas dimensiones que la imagen original.",
        );
      const path = await uploadDesignAsset(design.id, file, "images");
      change({ backgroundPath: path });
      toast(
        "Fondo añadido. Desactiva la cobertura de color en las zonas que ya no contienen texto.",
      );
    });
  }
  async function addFont(file?: File) {
    if (!design || !file) return;
    await run("Subiendo fuente…", async () => {
      if (design.fontAssets.length >= 12)
        throw new Error("Puedes guardar hasta 12 fuentes por diseño.");
      const family =
        file.name
          .replace(/\.[^.]+$/, "")
          .replace(/[^\p{L}\p{N} _-]/gu, "")
          .slice(0, 90) || "Fuente original";
      if (design.fontAssets.some((f) => f.family === family))
        throw new Error(
          "Esta fuente ya está añadida. Cambia el nombre del archivo si es otra variante.",
        );
      const font = await new FontFace(family, await file.arrayBuffer()).load();
      document.fonts.add(font);
      const path = await uploadDesignAsset(design.id, file, "fonts");
      change({ fontAssets: [...design.fontAssets, { family, path }] });
      toast("Fuente añadida. Selecciónala en cada zona correspondiente.");
    });
  }
  async function generate() {
    if (!design || !order) return;
    await run("Preparando vista previa…", async () => {
      designSchema.parse(design);
      const version = generation.current;
      if (!design.regions.length)
        throw new Error("Agrega al menos una zona de texto antes de generar.");
      const background = await loadDesignAsset(
          design.backgroundPath || design.originalPath,
        ),
        fonts = new Map<string, Blob>();
      await Promise.all(
        design.fontAssets.map(async (f) =>
          fonts.set(f.family, await loadDesignAsset(f.path)),
        ),
      );
      const rendered = await renderDesign(design, order, { background, fonts });
      const blob = await new Promise<Blob>((resolve, reject) =>
        rendered.canvas.toBlob(
          (b) =>
            b ? resolve(b) : reject(new Error("No se pudo generar la imagen.")),
          "image/png",
        ),
      );
      if (version !== generation.current)
        throw new Error(
          "El pedido cambió durante la generación. Genera la vista previa de nuevo para usar los datos actuales.",
        );
      setOutput({
        ...rendered,
        url: URL.createObjectURL(blob),
        orderSnapshot: structuredClone(order),
        designSnapshot: structuredClone(design),
      });
      setUnsavedOutput(true);
      setView("final");
    });
  }
  async function saveFinal() {
    if (!output) return;
    await run("Guardando imagen final…", async () => {
      const saved = await saveOrderArtwork(
        output.orderSnapshot,
        output.designSnapshot,
        output.canvas,
      );
      setArtwork(saved);
      setUnsavedOutput(false);
      setOutput(null);
      toast("Imagen final guardada en este pedido.");
    });
  }
  function addRegion() {
    if (!design) return;
    if (design.regions.length >= 80) {
      setError("El máximo es de 80 zonas por diseño.");
      return;
    }
    const next = newTextRegion();
    next.fontSize = Math.max(12, Math.round(design.width * 0.035));
    change({ regions: [...design.regions, next] });
    setSelected(next.id);
  }
  function startDrag(e: PointerEvent<HTMLButtonElement>, r: TextRegion) {
    if (busy) return;
    e.preventDefault();
    setSelected(r.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      left: r.x,
      top: r.y,
      id: r.id,
    };
  }
  function moveDrag(e: PointerEvent<HTMLButtonElement>) {
    const initial = drag.current,
      box = stage.current?.getBoundingClientRect();
    if (!initial || !box || !design) return;
    const r = design.regions.find((r) => r.id === initial.id);
    if (!r) return;
    change({
      regions: design.regions.map((item) =>
        item.id === r.id
          ? {
              ...item,
              x:
                Math.round(
                  Math.max(
                    0,
                    Math.min(
                      100 - r.width,
                      initial.left +
                        ((e.clientX - initial.x) / box.width) * 100,
                    ),
                  ) * 100,
                ) / 100,
              y:
                Math.round(
                  Math.max(
                    0,
                    Math.min(
                      100 - r.height,
                      initial.top +
                        ((e.clientY - initial.y) / box.height) * 100,
                    ),
                  ) * 100,
                ) / 100,
            }
          : item,
      ),
    });
  }
  const finalCanvas =
    output?.canvas ||
    (savedCanvas?.path === artwork?.path ? savedCanvas?.canvas : null);
  const finalUrl = output?.url || savedAsset.url;
  const staleArtwork = !!(
    artwork &&
    order &&
    !output &&
    (artwork.clientRevision !== (order.clientRevision || 0) ||
      artwork.confirmedQuantity !==
        (order.confirmedQuantity ?? order.requestedQuantity))
  );
  const finalPrintInfo = output
    ? output.designSnapshot
    : artwork
      ? {
          name: artwork.designName,
          printWidthMm: artwork.printWidthMm,
          printHeightMm: artwork.printHeightMm,
        }
      : null;
  if (!ordersLoaded) return <Loading />;
  if (!order)
    return (
      <Empty
        title="No se encontró este pedido"
        text={error || "Regresa a Pedidos para seleccionar una invitación."}
      >
        <Link to="/admin" className="button secondary">
          Volver a Pedidos
        </Link>
      </Empty>
    );
  return (
    <div className="design-page">
      <input
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        ref={backgroundRef}
        onChange={(e) => {
          void addBackground(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        ref={fontRef}
        onChange={(e) => {
          void addFont(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="page-heading design-heading">
        <div>
          <h1>Imagen final</h1>
          <p>
            {order.customerName} · {order.code}
          </p>
        </div>
        <div className="design-actions">
          <Link
            className="button secondary"
            to={`/admin?pedido=${encodeURIComponent(orderId)}`}
          >
            <ArrowLeft size={18} />
            Volver al pedido
          </Link>
          {design && view === "prepare" ? (
            <>
              <button
                className="button secondary"
                onClick={leave}
                disabled={!!busy}
              >
                <ArrowLeft size={18} />
                Elegir otro diseño
              </button>
              <button
                className="button primary"
                onClick={() => void save()}
                disabled={!!busy || !dirty}
              >
                <Save size={18} />
                Guardar ajustes{dirty ? " *" : ""}
              </button>
            </>
          ) : null}
        </div>
      </div>
      <div
        className="design-order-bar order-artwork-tabs"
        role="group"
        aria-label="Imagen del pedido"
      >
        <button
          className={view === "prepare" ? "button primary" : "button secondary"}
          aria-pressed={view === "prepare"}
          onClick={() => setView("prepare")}
          disabled={!!busy}
        >
          Preparar imagen
        </button>
        <button
          className={view === "final" ? "button primary" : "button secondary"}
          aria-pressed={view === "final"}
          onClick={() => setView("final")}
          disabled={!!busy}
        >
          Imagen final
        </button>
        <button className="text-link" onClick={() => setHelp(true)}>
          Cómo preparar la imagen
        </button>
      </div>
      {busy && (
        <p role="status" className="design-busy">
          {busy}
        </p>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
          <button
            className="icon-button"
            aria-label="Cerrar error"
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </p>
      )}
      {view === "final" ? (
        <section className="design-output order-artwork-output">
          <h2>
            {unsavedOutput
              ? "Vista previa sin guardar"
              : "Imagen final del pedido"}
          </h2>
          {staleArtwork && (
            <p role="status" className="design-warning">
              El pedido cambió después de guardar esta imagen. Prepara una nueva
              para usar los datos actuales.
            </p>
          )}
          {output && output.warnings.length > 0 && (
            <div className="design-warning" role="status">
              <strong>Revisa antes de imprimir</strong>
              <ul>
                {output.warnings.map((warning, i) => (
                  <li key={i}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
          {finalUrl ? (
            <img
              src={finalUrl}
              alt={`Imagen final de ${order.details.graduate}`}
            />
          ) : savedAsset.error ? (
            <p role="alert" className="error-box">
              {savedAsset.error}
            </p>
          ) : artwork ? (
            <Loading />
          ) : (
            <Empty
              title="Todavía no hay una imagen final"
              text="Selecciona un diseño y reemplaza sus textos con los datos de este pedido."
            >
              <button
                className="button primary"
                onClick={() => setView("prepare")}
              >
                Preparar imagen
              </button>
            </Empty>
          )}
          {finalUrl && (
            <div className="design-actions">
              {unsavedOutput && (
                <button
                  className="button primary"
                  onClick={() => void saveFinal()}
                  disabled={!!busy}
                >
                  <Save size={18} />
                  Guardar imagen final
                </button>
              )}
              <button
                className="button secondary"
                disabled={!!busy || !finalCanvas || staleArtwork}
                onClick={() =>
                  finalCanvas &&
                  void downloadDesignPng(
                    finalCanvas,
                    `${order.code}.png`,
                  ).catch((e) => setError(designError(e)))
                }
              >
                <Download size={18} />
                Exportar PNG
              </button>
              <button
                className="button secondary"
                disabled={
                  !!busy || !finalCanvas || !finalPrintInfo || staleArtwork
                }
                onClick={() =>
                  finalCanvas &&
                  finalPrintInfo &&
                  void printDesign(finalCanvas, finalPrintInfo).catch((e) =>
                    setError(designError(e)),
                  )
                }
              >
                <Printer size={18} />
                Imprimir / Guardar PDF
              </button>
              <button
                className="button secondary"
                disabled={!!busy}
                onClick={() => setView("prepare")}
              >
                {design ? "Ajustar imagen" : "Preparar otra imagen"}
              </button>
            </div>
          )}
          {artwork && !unsavedOutput && (
            <p className="design-hint">
              Diseño utilizado: {artwork.designName}. La imagen guardada
              permanece disponible al volver a este pedido.
            </p>
          )}
        </section>
      ) : !design ? (
        !loaded ? (
          <Loading />
        ) : designs.length ? (
          <div className="design-grid">
            {designs
              .filter((d) => !d.deleting)
              .map((d) => (
                <DesignCard key={d.id} design={d} open={() => open(d)} />
              ))}
          </div>
        ) : (
          <Empty
            title="No hay diseños disponibles"
            text="Carga las imágenes originales en la galería Diseños y después vuelve a este pedido."
          >
            <Link className="button primary" to="/admin/disenos">
              Ir a Diseños
            </Link>
          </Empty>
        )
      ) : (
        <>
          <div className="design-tools">
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={() =>
                design.regions.length ? setAnalyzeConfirm(true) : void detect()
              }
            >
              <ScanText size={18} />
              Detectar textos con IA
            </button>
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={addRegion}
            >
              <Plus size={18} />
              Añadir zona
            </button>
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={() => backgroundRef.current?.click()}
            >
              Cargar fondo sin textos
            </button>
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={() => fontRef.current?.click()}
            >
              Añadir fuente original
            </button>
          </div>
          <fieldset className="design-workspace" disabled={!!busy}>
            <div className="design-canvas-column">
              <p className="design-hint">
                Selecciona una zona para cambiar su dato. Arrástrala para
                moverla.
              </p>
              {asset.error ? (
                <p role="alert" className="error-box">
                  {asset.error}
                </p>
              ) : !asset.url ? (
                <Loading />
              ) : (
                <div
                  ref={stage}
                  className="design-stage"
                  style={{ aspectRatio: `${design.width}/${design.height}` }}
                >
                  <img
                    src={asset.url}
                    alt="Diseño original con zonas de reemplazo"
                    draggable={false}
                  />
                  {design.regions.map((r, i) => (
                    <button
                      key={r.id}
                      className={`design-region ${selected === r.id ? "selected" : ""}`}
                      style={{
                        left: `${r.x}%`,
                        top: `${r.y}%`,
                        width: `${r.width}%`,
                        height: `${r.height}%`,
                      }}
                      aria-label={`Zona ${i + 1}: ${designFields.find(([key]) => key === r.field)?.[1] || r.field}`}
                      onClick={() => setSelected(r.id)}
                      onPointerDown={(e) => startDrag(e, r)}
                      onPointerMove={moveDrag}
                      onPointerUp={() => {
                        drag.current = null;
                      }}
                      onPointerCancel={() => {
                        drag.current = null;
                      }}
                    >
                      <span>{i + 1}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="design-print-size">
                <label>
                  Ancho de impresión (mm)
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    step="0.1"
                    value={design.printWidthMm}
                    onChange={(e) =>
                      change({ printWidthMm: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  Alto de impresión (mm)
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    step="0.1"
                    value={design.printHeightMm}
                    onChange={(e) =>
                      change({ printHeightMm: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
              <p className="design-hint">
                <strong>Diseño seleccionado:</strong> {design.name}
              </p>
              {design.backgroundPath && (
                <button
                  className="text-link"
                  disabled={!!busy}
                  onClick={() => change({ backgroundPath: "" })}
                >
                  Volver a la imagen original
                </button>
              )}
            </div>
            <aside
              className="design-inspector"
              aria-label="Editor de zonas de texto"
            >
              <h2>Zonas de texto</h2>
              {design.regions.length > 0 && (
                <label>
                  Zona seleccionada
                  <select
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    {design.regions.map((r, i) => (
                      <option key={r.id} value={r.id}>
                        {i + 1}.{" "}
                        {designFields.find(([k]) => k === r.field)?.[1] ||
                          r.field}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!region ? (
                <p>Detecta los textos con IA o añade una zona para comenzar.</p>
              ) : (
                <>
                  <label>
                    Dato del cliente
                    <select
                      value={region.field}
                      onChange={(e) => changeRegion({ field: e.target.value })}
                    >
                      {designFields.map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {region.field === "template" && (
                    <label>
                      Texto y datos
                      <textarea
                        rows={4}
                        value={region.textTemplate}
                        onChange={(e) =>
                          changeRegion({ textTemplate: e.target.value })
                        }
                        placeholder="Mis padres {{father}} y {{mother}}"
                      />
                      <small>
                        Usa llaves dobles: {"{{graduate}}"}, {"{{father}}"},{" "}
                        {"{{school}}"}. Los demás nombres están en la lista de
                        datos.
                      </small>
                    </label>
                  )}
                  {region.originalText && (
                    <p className="design-original">
                      <strong>Texto detectado:</strong> {region.originalText}
                    </p>
                  )}
                  {order && (
                    <p className="design-replacement">
                      <strong>Se reemplazará por:</strong>
                      <br />
                      {resolveRegionText(region, order) ||
                        "Este dato está vacío en el pedido."}
                    </p>
                  )}
                  <div className="design-numbers">
                    {(
                      [
                        ["x", "Izquierda (%)"],
                        ["y", "Arriba (%)"],
                        ["width", "Ancho (%)"],
                        ["height", "Alto (%)"],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key}>
                        {label}
                        <input
                          type="number"
                          min={key === "width" || key === "height" ? 0.1 : 0}
                          max={100}
                          step="0.1"
                          value={region[key]}
                          onChange={(e) =>
                            changeRegion({ [key]: Number(e.target.value) })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <label>
                    Fuente
                    <select
                      value={region.fontFamily}
                      onChange={(e) =>
                        changeRegion({ fontFamily: e.target.value })
                      }
                    >
                      {![
                        "serif",
                        "sans-serif",
                        "Cormorant Garamond",
                        "Manrope",
                        ...design.fontAssets.map((f) => f.family),
                      ].includes(region.fontFamily) && (
                        <option value={region.fontFamily}>
                          {region.fontFamily} (detectada; carga la fuente)
                        </option>
                      )}
                      <option value="serif">Serif del sistema</option>
                      <option value="sans-serif">Sans del sistema</option>
                      <option value="Cormorant Garamond">
                        Cormorant Garamond
                      </option>
                      <option value="Manrope">Manrope</option>
                      {design.fontAssets.map((f) => (
                        <option key={f.path} value={f.family}>
                          {f.family} (archivo original)
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="design-numbers">
                    <label>
                      Tamaño (px)
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={region.fontSize}
                        onChange={(e) =>
                          changeRegion({ fontSize: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Color
                      <input
                        type="color"
                        value={region.color}
                        onChange={(e) =>
                          changeRegion({ color: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    Alineación
                    <select
                      value={region.align}
                      onChange={(e) =>
                        changeRegion({
                          align: e.target.value as TextRegion["align"],
                        })
                      }
                    >
                      <option value="left">Izquierda</option>
                      <option value="center">Centrado</option>
                      <option value="right">Derecha</option>
                    </select>
                  </label>
                  <div className="design-checks">
                    <label>
                      <input
                        type="checkbox"
                        checked={region.fontWeight === 700}
                        onChange={(e) =>
                          changeRegion({
                            fontWeight: e.target.checked ? 700 : 400,
                          })
                        }
                      />
                      Negrita
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={region.italic}
                        onChange={(e) =>
                          changeRegion({ italic: e.target.checked })
                        }
                      />
                      Cursiva
                    </label>
                  </div>
                  <label className="design-check">
                    <input
                      type="checkbox"
                      checked={!!region.backgroundColor}
                      onChange={(e) =>
                        changeRegion({
                          backgroundColor: e.target.checked ? "#ffffff" : "",
                        })
                      }
                    />
                    Cubrir el texto original
                  </label>
                  {region.backgroundColor && (
                    <label>
                      Color de cobertura
                      <input
                        type="color"
                        value={region.backgroundColor}
                        onChange={(e) =>
                          changeRegion({ backgroundColor: e.target.value })
                        }
                      />
                    </label>
                  )}
                  <small>
                    La cobertura es un rectángulo de color. En fondos con
                    adornos, usa el fondo sin textos para conservarlos.
                  </small>
                  <button
                    className="button danger"
                    disabled={!!busy}
                    onClick={() => {
                      change({
                        regions: design.regions.filter(
                          (r) => r.id !== selected,
                        ),
                      });
                      setSelected(
                        design.regions.find((r) => r.id !== selected)?.id || "",
                      );
                    }}
                  >
                    <Trash2 size={17} />
                    Eliminar esta zona
                  </button>
                </>
              )}
            </aside>
          </fieldset>
          <div className="design-generate">
            <div>
              <strong>
                {order
                  ? `Generar para ${order.customerName}`
                  : "Selecciona un pedido para generar"}
              </strong>
              <p>
                Revisa todas las apariciones del texto y la tipografía antes de
                exportar.
              </p>
            </div>
            <button
              className="button primary"
              disabled={!!busy || !order || !design.regions.length}
              onClick={() => void generate()}
            >
              Generar invitación
            </button>
          </div>
        </>
      )}
      <Sheet open={help} onOpenChange={setHelp} title="Cómo preparar un diseño">
        <ol className="fill-guide">
          <li>
            <strong>Elige una imagen guardada.</strong> Las imágenes originales
            se cargan en Diseños.
          </li>
          <li>
            <strong>Detecta y revisa los textos.</strong> La IA propone las
            zonas y el dato correspondiente. Puedes agregar varias zonas para un
            mismo dato.
          </li>
          <li>
            <strong>Conserva el fondo y la fuente.</strong> Para un resultado
            exacto, carga el fondo sin textos con las mismas dimensiones y el
            archivo de la tipografía. Una fuente detectada es una aproximación
            hasta que cargues la original.
          </li>
          <li>
            <strong>Guarda la imagen final.</strong> Genera y revisa el
            resultado, guárdalo en este pedido y después exporta PNG o usa
            Imprimir para guardar PDF.
          </li>
        </ol>
        <p>
          Si solo tienes una imagen terminada, puedes cubrir sus textos con un
          color. Revisa que esas coberturas no tapen adornos.
        </p>
        <button className="button primary full" onClick={() => setHelp(false)}>
          Entendido
        </button>
      </Sheet>
      <Sheet
        open={analyzeConfirm}
        onOpenChange={setAnalyzeConfirm}
        title="Volver a detectar textos"
      >
        <p>
          Las zonas actuales se reemplazarán por una nueva detección. El
          análisis utiliza la API de OpenAI.
        </p>
        <button className="button primary full" onClick={() => void detect()}>
          Detectar de nuevo
        </button>
        <button
          className="button secondary full"
          onClick={() => setAnalyzeConfirm(false)}
        >
          Cancelar
        </button>
      </Sheet>
    </div>
  );
}
