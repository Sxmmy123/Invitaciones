import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Check,
  ImageOff,
  ImagePlus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useSession } from "./context";
import { Empty, Loading, Sheet } from "./ui";
import type { DesignTemplate, DesignUsage } from "./design-model";
import {
  deleteDesign,
  designError,
  loadDesignAsset,
  saveDesign,
  uploadDesignAsset,
  watchDesigns,
  watchDesignUsage,
} from "./design-services";
import "./design-library.css";

type UploadStatus =
  "waiting" | "validating" | "uploading" | "saving" | "saved" | "error";
type ImageSize = { width: number; height: number };
type SortOrder = "used" | "recent" | "name";
type UploadItem = {
  id: string;
  file: File;
  name: string;
  status: UploadStatus;
  error: string;
  size?: ImageSize;
  originalPath?: string;
};
const uploadLabels: Record<UploadStatus, string> = {
  waiting: "En espera",
  validating: "Validando",
  uploading: "Subiendo",
  saving: "Guardando",
  saved: "Guardada",
  error: "No se pudo guardar",
};

async function imageSize(file: File): Promise<ImageSize> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (
    !["png", "jpg", "jpeg", "webp"].includes(extension || "") ||
    (file.type &&
      !["image/png", "image/jpeg", "image/webp"].includes(file.type))
  )
    throw new Error("Usa una imagen PNG, JPG o WebP.");
  if (!file.size || file.size > 20 * 1024 * 1024)
    throw new Error(
      "La imagen debe tener contenido y pesar como máximo 20 MB.",
    );
  let size: ImageSize;
  if (typeof createImageBitmap === "function") {
    let image: ImageBitmap;
    try {
      image = await createImageBitmap(file);
    } catch {
      throw new Error(
        "No se pudo abrir la imagen. Comprueba que el archivo no esté dañado.",
      );
    }
    try {
      size = { width: image.width, height: image.height };
    } finally {
      image.close();
    }
  } else {
    const url = URL.createObjectURL(file);
    try {
      size = await new Promise<ImageSize>((resolve, reject) => {
        const image = new Image();
        image.onload = () =>
          resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () =>
          reject(
            new Error(
              "No se pudo abrir la imagen. Comprueba que el archivo no esté dañado.",
            ),
          );
        image.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (
    !size.width ||
    !size.height ||
    size.width > 20000 ||
    size.height > 20000 ||
    size.width * size.height > 40_000_000
  )
    throw new Error(
      "Usa una imagen de hasta 40 megapíxeles y 20 000 px por lado.",
    );
  return size;
}

function imageName(file: File) {
  const name = file.name.replace(/\.[^.]+$/, "").trim();
  return (name.length >= 3 ? name : `Imagen ${name || "sin nombre"}`).slice(
    0,
    120,
  );
}

function useAsset(path: string, enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ url: "", error: "" });
  useEffect(() => {
    let active = true,
      url = "";
    setState({ url: "", error: "" });
    if (path && enabled)
      loadDesignAsset(path)
        .then((blob) => {
          url = URL.createObjectURL(blob);
          if (active) setState({ url, error: "" });
          else URL.revokeObjectURL(url);
        })
        .catch((error) => {
          if (active) setState({ url: "", error: designError(error) });
        });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, enabled, attempt]);
  return { ...state, retry: () => setAttempt((value) => value + 1) };
}

function DesignCard({
  design,
  open,
  confirmDelete,
  deleting,
  deleteBusy,
}: {
  design: DesignTemplate;
  open: () => void;
  confirmDelete: () => void;
  deleting: boolean;
  deleteBusy: boolean;
}) {
  const card = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(
    typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (visible || !card.current || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [visible]);
  const asset = useAsset(design.originalPath, visible);
  return (
    <article className="library-card">
      <button
        ref={card}
        type="button"
        className="library-card-open"
        onClick={open}
        disabled={deleting || !!design.deleting}
        aria-label={`Ver imagen ${design.name}`}
      >
        <span className="library-thumbnail">
          {asset.url ? (
            <img src={asset.url} alt="" loading="lazy" />
          ) : asset.error ? (
            <ImageOff size={30} aria-hidden="true" />
          ) : (
            <ImagePlus size={30} aria-hidden="true" />
          )}
        </span>
        <strong>{design.name}</strong>
      </button>
      <div className="library-card-footer">
        <span className="library-use-count">
          {design.useCount || 0} {design.useCount === 1 ? "pedido" : "pedidos"}
        </span>
        <button
          type="button"
          className="library-delete-button"
          disabled={deleteBusy}
          onClick={confirmDelete}
          aria-label={`${design.deleting ? "Reintentar eliminación de" : "Eliminar imagen"} ${design.name}`}
        >
          {deleting ? <span className="spinner" /> : <Trash2 size={15} />}
          {deleting
            ? "Eliminando…"
            : design.deleting
              ? "Reintentar eliminación"
              : "Eliminar"}
        </button>
      </div>
      {design.deleting && !deleting && (
        <p className="library-deleting-note">Eliminación pendiente.</p>
      )}
    </article>
  );
}

function ImagePreview({ design }: { design: DesignTemplate }) {
  const asset = useAsset(design.originalPath);
  return (
    <div className="library-preview">
      {asset.error ? (
        <div className="library-preview-error">
          <p className="error-box" role="alert">
            {asset.error}
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={asset.retry}
          >
            <RotateCcw size={18} />
            Volver a cargar imagen
          </button>
        </div>
      ) : asset.url ? (
        <img
          src={asset.url}
          alt={`Imagen original de ${design.name}`}
          width={design.width}
          height={design.height}
        />
      ) : (
        <Loading />
      )}
    </div>
  );
}

function DesignUsageList({ designId }: { designId: string }) {
  const [usage, setUsage] = useState<DesignUsage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setLoaded(false);
    setError("");
    return watchDesignUsage(
      designId,
      (items) => {
        setUsage(items);
        setLoaded(true);
      },
      (failure) => {
        setError(designError(failure));
        setLoaded(true);
      },
    );
  }, [designId, attempt]);
  return (
    <section className="library-usage" aria-labelledby="library-usage-title">
      <h3 id="library-usage-title">Usado en</h3>
      {!loaded ? (
        <p className="field-hint" role="status">
          Cargando pedidos…
        </p>
      ) : error ? (
        <div className="library-list-error">
          <p className="error-box" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="button secondary small"
            onClick={() => setAttempt((value) => value + 1)}
          >
            <RotateCcw size={16} /> Reintentar
          </button>
        </div>
      ) : !usage.length ? (
        <p className="field-hint">Todavía no se ha usado en ningún pedido.</p>
      ) : (
        <ul className="library-usage-list">
          {usage.map((item) => (
            <li key={item.orderId}>
              <div>
                <strong>{item.customerName}</strong>
                {item.code && <span>{item.code}</span>}
              </div>
              <Link
                className="button secondary small"
                to={`/admin?pedido=${encodeURIComponent(item.orderId)}`}
              >
                Ver pedido
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Designs() {
  const { user, admin, loading, roleLoading } = useSession();
  const [designs, setDesigns] = useState<DesignTemplate[]>([]),
    [loaded, setLoaded] = useState(false),
    [listError, setListError] = useState(""),
    [search, setSearch] = useState(""),
    [sort, setSort] = useState<SortOrder>("used"),
    [preview, setPreview] = useState<DesignTemplate | null>(null),
    [deleteTarget, setDeleteTarget] = useState<DesignTemplate | null>(null),
    [deletingId, setDeletingId] = useState(""),
    [deleteError, setDeleteError] = useState(""),
    [queue, setQueue] = useState<UploadItem[]>([]),
    [busy, setBusy] = useState(false),
    [listAttempt, setListAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null),
    mounted = useRef(true),
    running = useRef(false),
    deletingRef = useRef(false),
    queueRef = useRef<UploadItem[]>([]),
    confirmedIds = useRef(new Set<string>()),
    activeUid = useRef(user?.uid);
  activeUid.current = user?.uid;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardNavigation = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target = event.target;
      const link =
        target instanceof Element
          ? target.closest<HTMLAnchorElement>("a[href]")
          : null;
      if (
        !link ||
        link.hasAttribute("download") ||
        (link.target && link.target !== "_self")
      )
        return;
      const destination = new URL(link.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        destination.href === window.location.href
      )
        return;
      if (
        !window.confirm("Hay imágenes pendientes de subir. ¿Salir de Diseños?")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", guardNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", guardNavigation, true);
    };
  }, [busy]);

  function updateJob(id: string, patch: Partial<UploadItem>) {
    queueRef.current = queueRef.current.map((item) => {
      if (item.id !== id) return item;
      // A server-confirmed success must not become an error if the final read
      // fails after the creation transaction has already committed.
      if (item.status === "saved" && patch.status && patch.status !== "saved")
        return item;
      return { ...item, ...patch };
    });
    if (mounted.current) setQueue(queueRef.current);
  }
  useEffect(() => {
    if (!admin) return;
    setLoaded(false);
    setListError("");
    return watchDesigns(
      (items) => {
        setDesigns(items);
        setPreview((selected) => {
          if (!selected) return null;
          const current = items.find((item) => item.id === selected.id);
          return current && !current.deleting ? current : null;
        });
        setLoaded(true);
        confirmedIds.current = new Set(
          items
            .filter((item) => item.createdAt?.seconds != null)
            .map((item) => item.id),
        );
        queueRef.current = queueRef.current.map((item) =>
          confirmedIds.current.has(item.id)
            ? { ...item, status: "saved", error: "" }
            : item,
        );
        setQueue(queueRef.current);
      },
      (error) => {
        setListError(designError(error));
        setLoaded(true);
      },
    );
  }, [admin?.uid, listAttempt]);

  async function processQueue(ids: string[]) {
    if (running.current || !user || !admin) return;
    const owner = user.uid;
    running.current = true;
    setBusy(true);
    try {
      for (const id of ids) {
        if (!mounted.current || activeUid.current !== owner) break;
        const item = queueRef.current.find((entry) => entry.id === id);
        if (!item || item.status === "saved") continue;
        if (confirmedIds.current.has(id)) {
          updateJob(id, { status: "saved", error: "" });
          continue;
        }
        try {
          updateJob(id, { status: "validating", error: "" });
          const size = item.size || (await imageSize(item.file));
          updateJob(id, { size });
          if (!mounted.current || activeUid.current !== owner) break;
          let path = item.originalPath;
          if (!path) {
            updateJob(id, { status: "uploading" });
            const extension = item.file.name.split(".").pop()!.toLowerCase();
            path = await uploadDesignAsset(
              id,
              item.file,
              "images",
              `original.${extension}`,
            );
            updateJob(id, { originalPath: path });
          }
          if (!mounted.current || activeUid.current !== owner) break;
          if (confirmedIds.current.has(id)) {
            updateJob(id, { status: "saved", error: "" });
            continue;
          }
          updateJob(id, { status: "saving" });
          const scale = Math.min(210 / size.width, 2000 / size.height);
          const design: DesignTemplate = {
            id,
            name: item.name,
            ...size,
            printWidthMm: size.width * scale,
            printHeightMm: size.height * scale,
            originalPath: path,
            backgroundPath: "",
            fontAssets: [],
            regions: [],
            createdBy: owner,
          };
          await saveDesign(design, true);
          confirmedIds.current.add(id);
          updateJob(id, { status: "saved", error: "" });
        } catch (error) {
          if (confirmedIds.current.has(id))
            updateJob(id, { status: "saved", error: "" });
          else updateJob(id, { status: "error", error: designError(error) });
        }
      }
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function addFiles(files: FileList | null) {
    if (!files?.length || running.current) return;
    const items: UploadItem[] = Array.from(files).map((file) => ({
      id: crypto.randomUUID(),
      file,
      name: imageName(file),
      status: "waiting",
      error: "",
    }));
    queueRef.current = [...queueRef.current, ...items];
    setQueue(queueRef.current);
    void processQueue(items.map((item) => item.id));
  }
  function retryFailed() {
    if (running.current) return;
    const failed = queueRef.current
      .filter((item) => item.status === "error")
      .map((item) => item.id);
    for (const id of failed) updateJob(id, { status: "waiting", error: "" });
    void processQueue(failed);
  }
  function askToDelete(design: DesignTemplate) {
    if (deletingRef.current) return;
    setDeleteError("");
    setDeleteTarget(design);
  }
  async function confirmDeletion() {
    if (!deleteTarget || deletingRef.current) return;
    deletingRef.current = true;
    setDeletingId(deleteTarget.id);
    setDeleteError("");
    try {
      await deleteDesign(deleteTarget.id);
      if (mounted.current) setDeleteTarget(null);
    } catch (error) {
      if (mounted.current) setDeleteError(designError(error));
    } finally {
      deletingRef.current = false;
      if (mounted.current) setDeletingId("");
    }
  }

  if (loading || roleLoading) return <Loading />;
  if (!admin)
    return (
      <Navigate to={user ? "/admin/sin-acceso" : "/admin/ingresar"} replace />
    );
  const newest = (a: DesignTemplate, b: DesignTemplate) =>
    (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) ||
    ((b.createdAt as { nanoseconds?: number } | null)?.nanoseconds || 0) -
      ((a.createdAt as { nanoseconds?: number } | null)?.nanoseconds || 0) ||
    a.id.localeCompare(b.id);
  const filtered = designs
    .filter((design) =>
      design.name
        .toLocaleLowerCase("es")
        .includes(search.trim().toLocaleLowerCase("es")),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name, "es") || newest(a, b)
        : sort === "recent"
          ? newest(a, b)
          : (b.useCount || 0) - (a.useCount || 0) || newest(a, b),
    );
  const finished = queue.filter(
    (item) => item.status === "saved" || item.status === "error",
  ).length;
  const failedCount = queue.filter((item) => item.status === "error").length;
  return (
    <div className="design-library">
      <div className="page-top page-heading library-heading">
        <div>
          <h1>Diseños</h1>
          <p className="page-description">
            Guarda tus imágenes y consúltalas en esta biblioteca.
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Upload size={19} />
          Subir imágenes
        </button>
        <input
          ref={input}
          id="library-image-files"
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          className="library-file-input"
          aria-label="Seleccionar imágenes de diseños"
          disabled={busy}
          onChange={(event) => {
            addFiles(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
      </div>
      <p className="library-file-hint">
        Puedes elegir una o varias imágenes PNG, JPG o WebP. Hasta 20 MB por
        imagen.
      </p>
      {!!queue.length && (
        <section
          className="library-upload-panel"
          aria-labelledby="library-upload-title"
        >
          <div className="library-upload-heading">
            <h2 id="library-upload-title">Subida de imágenes</h2>
            {failedCount > 0 && (
              <button
                type="button"
                className="button secondary small"
                disabled={busy}
                onClick={retryFailed}
              >
                <RotateCcw size={16} />
                Reintentar fallidas
              </button>
            )}
          </div>
          <p className="library-progress-label" role="status">
            {busy
              ? `Procesando imágenes: ${finished} de ${queue.length}.`
              : `Proceso terminado: ${queue.filter((item) => item.status === "saved").length} guardadas${failedCount ? ` y ${failedCount} con errores` : ""}.`}
          </p>
          <progress
            value={finished}
            max={queue.length}
            aria-label="Progreso de la subida de imágenes"
          />
          <ol className="library-upload-list">
            {queue.map((item) => (
              <li
                key={item.id}
                className={"library-upload-item upload-" + item.status}
              >
                <span className="library-upload-icon" aria-hidden="true">
                  {item.status === "saved" ? (
                    <Check size={18} />
                  ) : item.status === "error" ? (
                    <ImageOff size={18} />
                  ) : ["validating", "uploading", "saving"].includes(
                      item.status,
                    ) ? (
                    <span className="spinner" />
                  ) : (
                    <ImagePlus size={18} />
                  )}
                </span>
                <div>
                  <strong>{item.file.name}</strong>
                  {item.error && <p>{item.error}</p>}
                </div>
                <span className="library-upload-state">
                  {uploadLabels[item.status]}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {designs.length > 0 && (
        <div className="library-toolbar">
          <label className="search-field library-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar imagen por nombre"
              placeholder="Buscar imagen"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="library-sort">
            <span>Ordenar por</span>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortOrder)}
            >
              <option value="used">Más usados</option>
              <option value="recent">Recientes</option>
              <option value="name">Nombre</option>
            </select>
          </label>
        </div>
      )}
      {listError && (
        <div className="library-list-error">
          <p className="error-box" role="alert">
            {listError}
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={() => setListAttempt((value) => value + 1)}
          >
            <RotateCcw size={18} />
            Volver a cargar biblioteca
          </button>
        </div>
      )}
      {!loaded ? (
        <Loading />
      ) : !filtered.length && !listError ? (
        <Empty
          icon={ImagePlus}
          title={
            designs.length
              ? "No encontramos esa imagen."
              : "Aún no hay imágenes guardadas."
          }
          text={
            designs.length
              ? "Prueba con otro nombre."
              : "Usa Subir imágenes para añadir una o varias."
          }
        />
      ) : (
        <div className="library-grid">
          {filtered.map((design) => (
            <DesignCard
              key={design.id}
              design={design}
              open={() => setPreview(design)}
              confirmDelete={() => askToDelete(design)}
              deleting={deletingId === design.id}
              deleteBusy={!!deletingId}
            />
          ))}
        </div>
      )}
      {preview && (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) setPreview(null);
          }}
          title={preview.name}
          wide
        >
          <ImagePreview key={preview.originalPath} design={preview} />
          <DesignUsageList key={preview.id} designId={preview.id} />
        </Sheet>
      )}
      {deleteTarget && (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open && !deletingRef.current) setDeleteTarget(null);
          }}
          title="Eliminar imagen"
          description="La imagen se quitará de la biblioteca. Las imágenes finales ya guardadas en los pedidos seguirán disponibles."
        >
          <p className="library-delete-name">{deleteTarget.name}</p>
          <p className="field-hint">Esta acción no se puede deshacer.</p>
          {deleteError && (
            <p className="error-box" role="alert">
              {deleteError}
            </p>
          )}
          <div className="library-confirm-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!!deletingId}
              onClick={() => setDeleteTarget(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="button primary library-confirm-delete"
              disabled={!!deletingId}
              onClick={() => void confirmDeletion()}
            >
              {deletingId ? <span className="spinner" /> : <Trash2 size={18} />}
              {deletingId ? "Eliminando…" : "Eliminar"}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
