import * as Dialog from "@radix-ui/react-dialog";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  ImageOff,
  PanelRight,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { DesignTemplate } from "./design-model";
import { designError, loadDesignAsset } from "./design-services";
import "./design-image-viewer.css";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type View = Point & { scale: number };
type Gesture =
  | { type: "pan"; point: Point; view: View }
  | { type: "pinch"; distance: number; scale: number; imagePoint: Point };
type Asset = Size & { key: string; url: string; error: string };

function fitScale(image: Size, viewport: Size) {
  if (!image.width || !image.height || !viewport.width || !viewport.height)
    return 1;
  return Math.min(
    Math.max(1, viewport.width - 32) / image.width,
    Math.max(1, viewport.height - 32) / image.height,
    1,
  );
}

function clampView(view: View, image: Size, viewport: Size): View {
  const minimum = fitScale(image, viewport) / 4;
  const scale = Math.max(minimum, Math.min(8, view.scale));
  const limitX = Math.max(0, (image.width * scale - viewport.width) / 2);
  const limitY = Math.max(0, (image.height * scale - viewport.height) / 2);
  return {
    scale,
    x: Math.max(-limitX, Math.min(limitX, view.x)),
    y: Math.max(-limitY, Math.min(limitY, view.y)),
  };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export type DesignImageViewerProps = {
  designs: DesignTemplate[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  children?: ReactNode;
};

export default function DesignImageViewer({
  designs,
  selectedId,
  onSelect,
  onClose,
  children,
}: DesignImageViewerProps) {
  const available = designs.filter((design) => !design.deleting);
  const selectedIndex = available.findIndex(
    (design) => design.id === selectedId,
  );
  const selected = available[selectedIndex];
  const assetKey = selected ? `${selected.id}:${selected.originalPath}` : "";
  const [asset, setAsset] = useState<Asset>({
    key: "",
    url: "",
    error: "",
    width: 0,
    height: 0,
  });
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [returnFocus] = useState<HTMLElement | null>(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const bindStage = useCallback((element: HTMLDivElement | null) => {
    stage.current = element;
    setStageElement(element);
  }, []);
  const imageSize = useRef<Size>({ width: 0, height: 0 });
  const viewportSize = useRef<Size>({ width: 0, height: 0 });
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0 });
  const fitted = useRef(true);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const ready = asset.key === assetKey && !!asset.url;
  const currentError = asset.key === assetKey ? asset.error : "";

  function updateView(next: View) {
    const clamped = clampView(next, imageSize.current, viewportSize.current);
    viewRef.current = clamped;
    setView(clamped);
  }
  function fit() {
    fitted.current = true;
    updateView({
      scale: fitScale(imageSize.current, viewportSize.current),
      x: 0,
      y: 0,
    });
  }
  function localPoint(point: Point): Point {
    const rect = stage.current?.getBoundingClientRect();
    return rect
      ? {
          x: point.x - rect.left - rect.width / 2,
          y: point.y - rect.top - rect.height / 2,
        }
      : { x: 0, y: 0 };
  }
  function zoom(scale: number, point: Point = { x: 0, y: 0 }) {
    if (!imageSize.current.width) return;
    const before = viewRef.current;
    const clampedScale = clampView(
      { ...before, scale },
      imageSize.current,
      viewportSize.current,
    ).scale;
    fitted.current = false;
    updateView({
      scale: clampedScale,
      x: point.x - ((point.x - before.x) / before.scale) * clampedScale,
      y: point.y - ((point.y - before.y) / before.scale) * clampedScale,
    });
  }
  function navigate(offset: number) {
    const next = available[selectedIndex + offset];
    if (next) onSelect(next.id);
  }

  useEffect(() => {
    if (!selected) onClose();
  }, [selected?.id, onClose]);

  useEffect(() => {
    let active = true;
    let url = "";
    let image: HTMLImageElement | null = null;
    setAsset({ key: assetKey, url: "", error: "", width: 0, height: 0 });
    if (selected?.originalPath)
      loadDesignAsset(selected.originalPath)
        .then((blob) => {
          if (!active) return;
          url = URL.createObjectURL(blob);
          image = new Image();
          image.onload = () => {
            if (!active || !image) return;
            if (!image.naturalWidth || !image.naturalHeight) {
              setAsset({
                key: assetKey,
                url: "",
                error: "La imagen no tiene un tamaño válido.",
                width: 0,
                height: 0,
              });
              return;
            }
            setAsset({
              key: assetKey,
              url,
              error: "",
              width: image.naturalWidth,
              height: image.naturalHeight,
            });
          };
          image.onerror = () => {
            if (active)
              setAsset({
                key: assetKey,
                url: "",
                error: "No se pudo abrir la imagen. Vuelve a intentarlo.",
                width: 0,
                height: 0,
              });
          };
          image.src = url;
        })
        .catch((error) => {
          if (active)
            setAsset({
              key: assetKey,
              url: "",
              error: designError(error),
              width: 0,
              height: 0,
            });
        });
    return () => {
      active = false;
      if (image) {
        image.onload = null;
        image.onerror = null;
      }
      if (url) URL.revokeObjectURL(url);
    };
  }, [assetKey, attempt]);

  useLayoutEffect(() => {
    pointers.current.clear();
    gesture.current = null;
    setDragging(false);
    imageSize.current = ready
      ? { width: asset.width, height: asset.height }
      : { width: 0, height: 0 };
    fit();
  }, [assetKey, asset.url, ready]);

  useLayoutEffect(() => {
    const element = stageElement;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      viewportSize.current = { width: rect.width, height: rect.height };
      if (fitted.current) fit();
      else updateView(viewRef.current);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [stageElement]);

  useEffect(() => {
    const element = stageElement;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!imageSize.current.width) return;
      event.preventDefault();
      const delta =
        event.deltaY *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? viewportSize.current.height
            : 1);
      zoom(
        viewRef.current.scale *
          Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.0025),
        localPoint({ x: event.clientX, y: event.clientY }),
      );
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [stageElement]);

  function beginGesture() {
    const points = [...pointers.current.values()];
    const current = viewRef.current;
    if (points.length >= 2) {
      const center = localPoint(midpoint(points[0], points[1]));
      gesture.current = {
        type: "pinch",
        distance: Math.max(1, distance(points[0], points[1])),
        scale: current.scale,
        imagePoint: {
          x: (center.x - current.x) / current.scale,
          y: (center.y - current.y) / current.scale,
        },
      };
    } else if (points.length === 1) {
      gesture.current = { type: "pan", point: points[0], view: current };
    } else gesture.current = null;
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!ready || (event.pointerType === "mouse" && event.button !== 0)) return;
    if ((event.target as Element).closest("button, a, input, select, textarea"))
      return;
    event.preventDefault();
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture();
    setDragging(true);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    event.preventDefault();
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const points = [...pointers.current.values()];
    const current = gesture.current;
    fitted.current = false;
    if (current.type === "pinch" && points.length >= 2) {
      const center = localPoint(midpoint(points[0], points[1]));
      const scale = clampView(
        {
          ...viewRef.current,
          scale:
            (current.scale * distance(points[0], points[1])) / current.distance,
        },
        imageSize.current,
        viewportSize.current,
      ).scale;
      updateView({
        scale,
        x: center.x - current.imagePoint.x * scale,
        y: center.y - current.imagePoint.y * scale,
      });
    } else if (current.type === "pan" && points.length === 1) {
      updateView({
        scale: current.view.scale,
        x: current.view.x + points[0].x - current.point.x,
        y: current.view.y + points[0].y - current.point.y,
      });
    }
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    beginGesture();
    setDragging(pointers.current.size > 0);
  }
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      target.closest(
        "input, textarea, select, [contenteditable='true'], [role='textbox']",
      )
    )
      return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      navigate(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      navigate(1);
    } else if (ready && ["+", "=", "-", "0"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "0") fit();
      else zoom(viewRef.current.scale * (event.key === "-" ? 1 / 1.25 : 1.25));
    }
  }

  if (!selected) return null;
  const minimum = fitScale(imageSize.current, viewportSize.current) / 4;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="design-viewer-overlay" />
        <Dialog.Content
          className="design-image-viewer"
          onKeyDown={keyboard}
          onCloseAutoFocus={(event) => {
            if (returnFocus?.isConnected) {
              event.preventDefault();
              returnFocus.focus({ preventScroll: true });
            }
          }}
        >
          <Dialog.Description className="design-viewer-sr-only">
            Visor de imágenes. Usa las flechas izquierda y derecha para cambiar
            de imagen, más y menos para ampliar o reducir, y cero para ajustar a
            la pantalla. Puedes arrastrar la imagen y usar dos dedos para
            ampliar. Escape cierra el visor.
          </Dialog.Description>
          <header className="design-viewer-header">
            <div className="design-viewer-heading">
              <Dialog.Title title={selected.name}>{selected.name}</Dialog.Title>
              <span aria-live="polite">
                {selectedIndex + 1} de {available.length}
              </span>
            </div>
            {children && (
              <button
                type="button"
                className="design-viewer-button design-viewer-details-toggle"
                aria-label="Pedidos de este diseño"
                aria-expanded={detailsOpen}
                aria-controls="design-viewer-details"
                onClick={() => setDetailsOpen((open) => !open)}
              >
                <PanelRight size={20} aria-hidden="true" />
                <span>Pedidos</span>
              </button>
            )}
            <Dialog.Close asChild>
              <button
                type="button"
                className="design-viewer-button"
                aria-label="Cerrar visor"
              >
                <X size={23} />
              </button>
            </Dialog.Close>
          </header>
          <div className="design-viewer-body">
            <div
              ref={bindStage}
              className={
                "design-viewer-stage" +
                (dragging ? " is-dragging" : "") +
                (ready ? " has-image" : "")
              }
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={pointerUp}
              onLostPointerCapture={pointerUp}
              onDoubleClick={(event) => {
                if (!ready || (event.target as Element).closest("button, a"))
                  return;
                const scale = fitScale(imageSize.current, viewportSize.current);
                if (Math.abs(viewRef.current.scale - scale) < 0.001)
                  zoom(
                    Math.max(1, scale * 2),
                    localPoint({ x: event.clientX, y: event.clientY }),
                  );
                else fit();
              }}
            >
              {currentError ? (
                <div className="design-viewer-message" role="alert">
                  <ImageOff size={36} aria-hidden="true" />
                  <p>{currentError}</p>
                  <button
                    type="button"
                    className="design-viewer-button"
                    onClick={() => setAttempt((value) => value + 1)}
                  >
                    <RotateCcw size={19} /> Volver a cargar
                  </button>
                </div>
              ) : ready ? (
                <img
                  key={asset.url}
                  src={asset.url}
                  alt={selected.name}
                  draggable={false}
                  className="design-viewer-image"
                  style={{
                    width: asset.width,
                    height: asset.height,
                    marginLeft: -asset.width / 2,
                    marginTop: -asset.height / 2,
                    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                  }}
                />
              ) : (
                <div className="design-viewer-message" role="status">
                  <span className="spinner" />
                  <p>Cargando imagen…</p>
                </div>
              )}
              <button
                type="button"
                className="design-viewer-button design-viewer-previous"
                aria-label="Imagen anterior"
                aria-keyshortcuts="ArrowLeft"
                disabled={selectedIndex === 0}
                onClick={() => navigate(-1)}
              >
                <ChevronLeft size={29} />
              </button>
              <button
                type="button"
                className="design-viewer-button design-viewer-next"
                aria-label="Imagen siguiente"
                aria-keyshortcuts="ArrowRight"
                disabled={selectedIndex === available.length - 1}
                onClick={() => navigate(1)}
              >
                <ChevronRight size={29} />
              </button>
            </div>
            {children && detailsOpen && (
              <aside
                id="design-viewer-details"
                className="design-viewer-details"
                aria-label="Pedidos de este diseño"
              >
                <div className="design-viewer-details-header">
                  <strong>Pedidos</strong>
                  <button
                    type="button"
                    className="design-viewer-button"
                    aria-label="Ocultar pedidos"
                    onClick={() => setDetailsOpen(false)}
                  >
                    <X size={20} />
                  </button>
                </div>
                <div className="design-viewer-details-content">{children}</div>
              </aside>
            )}
          </div>
          <footer
            className="design-viewer-toolbar"
            aria-label="Controles de la imagen"
          >
            <div className="design-viewer-zoom-controls">
              <button
                type="button"
                className="design-viewer-button"
                aria-label="Reducir imagen"
                disabled={!ready || view.scale <= minimum + 0.0001}
                onClick={() => zoom(viewRef.current.scale / 1.25)}
              >
                <ZoomOut size={22} />
              </button>
              <output
                className="design-viewer-zoom-value"
                aria-label={`Zoom: ${Math.round(view.scale * 100)} por ciento`}
              >
                {ready ? `${Math.round(view.scale * 100)} %` : "—"}
              </output>
              <button
                type="button"
                className="design-viewer-button"
                aria-label="Ampliar imagen"
                disabled={!ready || view.scale >= 8}
                onClick={() => zoom(viewRef.current.scale * 1.25)}
              >
                <ZoomIn size={22} />
              </button>
            </div>
            <div className="design-viewer-size-controls">
              <button
                type="button"
                className="design-viewer-button"
                aria-label="Ajustar imagen a la pantalla"
                disabled={!ready}
                onClick={fit}
              >
                <Expand size={20} aria-hidden="true" />
                <span>Ajustar</span>
              </button>
              <button
                type="button"
                className="design-viewer-button"
                aria-label="Tamaño real, 100 por ciento"
                disabled={!ready}
                onClick={() => zoom(1)}
              >
                100 %
              </button>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
