import {
  resolveRegionText,
  type DesignTemplate,
  type TextRegion,
} from "./design-model";
import type { Order } from "./model";

export interface TextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  overflow: boolean;
}

function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter === "function")
    return [
      ...new Intl.Segmenter("es", { granularity: "grapheme" }).segment(text),
    ].map((part) => part.segment);
  return Array.from(text);
}

/** Wrap paragraphs without truncating names or splitting a Unicode grapheme. */
export function wrapText(
  text: string,
  width: number,
  measure: (value: string) => number,
): string[] {
  if (!Number.isFinite(width) || width <= 0)
    throw new Error("El ancho del texto debe ser mayor que cero.");
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    const words = paragraph
      .trim()
      .split(/[^\S\n]+/u)
      .filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (measure(candidate) <= width) {
        line = candidate;
        continue;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      if (measure(word) <= width) {
        line = word;
        continue;
      }
      for (const character of graphemes(word)) {
        if (line && measure(line + character) > width) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Find the largest size that fits, preserving every line and character. */
export function fitText(
  text: string,
  width: number,
  height: number,
  fontSize: number,
  measure: (value: string, size: number) => number,
  minimumSize = Math.max(1, Math.min(8, fontSize)),
): TextLayout {
  if (
    ![width, height, fontSize, minimumSize].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  )
    throw new Error(
      "El rectángulo y el tamaño de fuente deben ser mayores que cero.",
    );
  const layout = (size: number): TextLayout => {
    const lines = wrapText(text, width, (value) => measure(value, size));
    const lineHeight = size * 1.2;
    return {
      lines,
      fontSize: size,
      lineHeight,
      overflow:
        lines.length * lineHeight > height + 0.01 ||
        lines.some((line) => measure(line, size) > width + 0.01),
    };
  };
  const original = layout(fontSize);
  if (!original.overflow) return original;
  let low = Math.min(minimumSize, fontSize),
    high = fontSize;
  let best = layout(low);
  if (best.overflow) return best;
  for (let attempt = 0; attempt < 16; attempt++) {
    const middle = (low + high) / 2;
    const candidate = layout(middle);
    if (candidate.overflow) high = middle;
    else {
      low = middle;
      best = candidate;
    }
  }
  return best;
}

function stableId(value: string) {
  let result = 2166136261;
  for (const character of value)
    result = Math.imul(result ^ character.charCodeAt(0), 16777619);
  return (result >>> 0).toString(16);
}
function fontKey(value: string) {
  return value
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .toLocaleLowerCase("es");
}
function cssString(value: string) {
  return (
    '"' +
    value
      .replace(/[\r\n\f]/g, " ")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"') +
    '"'
  );
}
function fontSpec(region: TextRegion, size: number, family: string) {
  return `${region.italic ? "italic " : ""}${region.fontWeight} ${size}px ${family === "serif" || family === "sans-serif" ? family : cssString(family)}`;
}

async function loadBackground(
  blob: Blob,
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch {
      /* Try the image decoder used by Safari. */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error("No se pudo abrir la imagen de fondo del diseño."));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function validCanvasColor(context: CanvasRenderingContext2D, value: string) {
  if (!value.trim()) return false;
  const previous = context.fillStyle;
  context.fillStyle = "#010203";
  context.fillStyle = value;
  const first = context.fillStyle;
  context.fillStyle = "#040506";
  context.fillStyle = value;
  const second = context.fillStyle;
  context.fillStyle = previous;
  return first === second;
}

const maximumCachedFonts = 64;
const fontCaches = new WeakMap<FontFaceSet, Map<string, Promise<FontFace>>>();

async function cachedFont(
  fontSet: FontFaceSet,
  family: string,
  create: () => Promise<FontFace>,
) {
  let cache = fontCaches.get(fontSet);
  if (!cache) {
    cache = new Map();
    fontCaches.set(fontSet, cache);
  }
  const existing = cache.get(family);
  if (existing) return existing;
  // Never evict a face used by an existing canvas: browsers may defer raster
  // work until PNG export or printing. New faces use an explicit fallback at
  // the cap; document teardown releases the entire cache safely.
  if (cache.size >= maximumCachedFonts)
    throw new Error("Se alcanzó el límite de fuentes cargadas en esta sesión.");
  const currentCache = cache;
  const pending = Promise.resolve()
    .then(create)
    .then((loaded) => {
      fontSet.add(loaded);
      return loaded;
    })
    .catch((error) => {
      currentCache.delete(family);
      throw error;
    });
  currentCache.set(family, pending);
  return pending;
}

async function prepareFonts(
  template: DesignTemplate,
  fonts: Map<string, Blob>,
  warnings: Set<string>,
): Promise<Map<string, string>> {
  const selected = new Set(
    template.regions.map((region) => fontKey(region.fontFamily)),
  );
  const families = new Map<string, string>([
    ["serif", "serif"],
    ["sans-serif", "sans-serif"],
  ]);
  const fontSet = document.fonts;
  const nativeFamilies = new Set<string>();
  for (const asset of template.fontAssets) {
    const key = fontKey(asset.family);
    if (!selected.has(key)) continue;
    const blob = fonts.get(asset.path) || fonts.get(asset.family);
    if (!blob || typeof FontFace !== "function" || !fontSet) {
      warnings.add(
        `No se pudo cargar la fuente subida «${asset.family}». Se sustituirá por serif.`,
      );
      families.set(key, "serif");
      continue;
    }
    const family =
      "InvitaUploaded_" +
      stableId(template.id + ":" + asset.path + ":" + asset.family);
    try {
      await cachedFont(fontSet, family, async () =>
        new FontFace(family, await blob.arrayBuffer()).load(),
      );
      families.set(key, family);
      if (
        template.regions.some(
          (region) =>
            fontKey(region.fontFamily) === key &&
            (region.italic || region.fontWeight === 700),
        )
      )
        warnings.add(
          `La fuente subida «${asset.family}» no declara variantes: el navegador puede sintetizar negrita o cursiva.`,
        );
    } catch {
      families.set(key, "serif");
      warnings.add(
        `Falló el archivo de fuente «${asset.family}». Se sustituirá por serif.`,
      );
    }
  }
  for (const region of template.regions) {
    const key = fontKey(region.fontFamily);
    if (families.has(key)) continue;
    const bundled =
      key === "manrope" || key === "manrope variable"
        ? "Manrope Variable"
        : key === "cormorant garamond"
          ? "Cormorant Garamond"
          : null;
    try {
      if (!fontSet) throw new Error("FontFaceSet unavailable");
      if (bundled) {
        const loaded = await fontSet.load(
          fontSpec(region, region.fontSize, bundled),
          "Ágj 0123",
        );
        if (
          !loaded.length ||
          !fontSet.check(fontSpec(region, region.fontSize, bundled), "Ágj 0123")
        )
          throw new Error("Font unavailable");
        families.set(key, bundled);
        if (
          bundled === "Cormorant Garamond" &&
          (region.fontWeight === 700 || region.italic)
        )
          warnings.add(
            "Cormorant Garamond puede usar una variante sintetizada para la negrita o cursiva seleccionada.",
          );
      } else {
        if (typeof FontFace !== "function")
          throw new Error("FontFace unavailable");
        const family = "InvitaLocal_" + stableId(region.fontFamily);
        await cachedFont(fontSet, family, () =>
          new FontFace(family, `local(${cssString(region.fontFamily)})`).load(),
        );
        // Validate that the native face exists, but draw through its original
        // family. Some browser hosts map local() aliases to incorrect glyphs.
        families.set(key, region.fontFamily);
        nativeFamilies.add(key);
        if (region.italic || region.fontWeight === 700)
          warnings.add(
            `La fuente local «${region.fontFamily}» puede usar negrita o cursiva sintetizada.`,
          );
      }
    } catch {
      families.set(key, "serif");
      warnings.add(
        `La fuente «${region.fontFamily}» no está disponible. Se sustituirá por serif; sube el archivo de fuente para conservarla.`,
      );
    }
  }
  // A family may occur several times with different styles. Load each style,
  // including variants that were not present on the family's first region.
  for (const region of template.regions) {
    const key = fontKey(region.fontFamily);
    const family = families.get(key);
    if (family === "Manrope Variable" || family === "Cormorant Garamond") {
      try {
        const loaded = await fontSet.load(
          fontSpec(region, region.fontSize, family),
          "Ágj 0123",
        );
        if (
          !loaded.length ||
          !fontSet.check(fontSpec(region, region.fontSize, family), "Ágj 0123")
        )
          throw new Error("Font variant unavailable");
      } catch {
        families.set(key, "serif");
        warnings.add(
          `No se pudo cargar la variante de «${region.fontFamily}». Se sustituirá por serif.`,
        );
      }
      if (
        family === "Cormorant Garamond" &&
        (region.italic || region.fontWeight === 700)
      )
        warnings.add(
          "Cormorant Garamond puede usar una variante sintetizada para la negrita o cursiva seleccionada.",
        );
    } else if (
      nativeFamilies.has(key) &&
      (region.italic || region.fontWeight === 700)
    ) {
      warnings.add(
        `La fuente local «${region.fontFamily}» puede usar negrita o cursiva sintetizada.`,
      );
    }
  }
  if (fontSet) await fontSet.ready;
  return families;
}

export async function renderDesign(
  template: DesignTemplate,
  order: Order,
  assets: { background: Blob; fonts: Map<string, Blob> },
): Promise<{ canvas: HTMLCanvasElement; warnings: string[] }> {
  const warnings = new Set<string>();
  const background = await loadBackground(assets.background);
  try {
    const width =
      "naturalWidth" in background ? background.naturalWidth : background.width;
    const height =
      "naturalHeight" in background
        ? background.naturalHeight
        : background.height;
    if (
      !width ||
      !height ||
      width > 20000 ||
      height > 20000 ||
      width * height > 100_000_000
    )
      throw new Error(
        "La imagen del diseño tiene dimensiones vacías o demasiado grandes para este navegador.",
      );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error(
        "Este navegador no permite preparar el diseño en canvas.",
      );
    context.drawImage(background, 0, 0, width, height);
    if (width !== template.width || height !== template.height)
      warnings.add(
        "Las dimensiones del fondo difieren de la plantilla. Se conservó la resolución original del fondo y se ajustó la escala del texto.",
      );
    const families = await prepareFonts(template, assets.fonts, warnings);
    const scale = template.width > 0 ? width / template.width : 1;
    for (const region of template.regions) {
      const coordinates = [
        region.x,
        region.y,
        region.width,
        region.height,
        region.fontSize,
      ];
      if (
        !coordinates.every(Number.isFinite) ||
        region.x < 0 ||
        region.y < 0 ||
        region.width <= 0 ||
        region.height <= 0 ||
        region.x + region.width > 100.05 ||
        region.y + region.height > 100.05 ||
        region.fontSize <= 0
      ) {
        warnings.add(
          `La región «${region.id}» tiene medidas inválidas y no se dibujó.`,
        );
        continue;
      }
      const rectangle = {
        x: (region.x / 100) * width,
        y: (region.y / 100) * height,
        width: (region.width / 100) * width,
        height: (region.height / 100) * height,
      };
      const text = resolveRegionText(region, order);
      context.save();
      context.beginPath();
      context.rect(rectangle.x, rectangle.y, rectangle.width, rectangle.height);
      context.clip();
      if (region.backgroundColor.trim()) {
        if (validCanvasColor(context, region.backgroundColor)) {
          context.fillStyle = region.backgroundColor;
          context.fillRect(
            rectangle.x,
            rectangle.y,
            rectangle.width,
            rectangle.height,
          );
        } else
          warnings.add(
            `El color de fondo de «${region.id}» no es válido. Se conservó el fondo original.`,
          );
      }
      if (!text) {
        context.restore();
        continue;
      }
      const family = families.get(fontKey(region.fontFamily)) || "serif";
      const originalSize = region.fontSize * scale;
      const layout = fitText(
        text,
        rectangle.width,
        rectangle.height,
        originalSize,
        (value, size) => {
          context.font = fontSpec(region, size, family);
          return context.measureText(value).width;
        },
      );
      context.font = fontSpec(region, layout.fontSize, family);
      context.textAlign = region.align;
      context.textBaseline = "top";
      context.fillStyle = validCanvasColor(context, region.color)
        ? region.color
        : "#000000";
      if (!validCanvasColor(context, region.color))
        warnings.add(
          `El color de texto de «${region.id}» no es válido. Se usó negro.`,
        );
      const x =
        rectangle.x +
        (region.align === "center"
          ? rectangle.width / 2
          : region.align === "right"
            ? rectangle.width
            : 0);
      const top =
        rectangle.y +
        Math.max(
          0,
          (rectangle.height - layout.lines.length * layout.lineHeight) / 2,
        );
      let glyphOverflow = false;
      layout.lines.forEach((line, index) => {
        const y = top + index * layout.lineHeight;
        const metrics = context.measureText(line);
        if (
          [
            metrics.actualBoundingBoxLeft,
            metrics.actualBoundingBoxRight,
            metrics.actualBoundingBoxAscent,
            metrics.actualBoundingBoxDescent,
          ].every(Number.isFinite)
        ) {
          glyphOverflow ||=
            x - metrics.actualBoundingBoxLeft < rectangle.x - 0.5 ||
            x + metrics.actualBoundingBoxRight >
              rectangle.x + rectangle.width + 0.5 ||
            y - metrics.actualBoundingBoxAscent < rectangle.y - 0.5 ||
            y + metrics.actualBoundingBoxDescent >
              rectangle.y + rectangle.height + 0.5;
        }
        context.fillText(line, x, y);
      });
      if (layout.overflow)
        warnings.add(
          `El texto de «${region.id}» no cabe en la región y queda recortado. Amplía la región o reduce el contenido.`,
        );
      else if (layout.fontSize < originalSize * 0.75)
        warnings.add(
          `El texto de «${region.id}» se redujo de ${Math.round(originalSize)} a ${Math.round(layout.fontSize)} px para ajustarse. Revisa su legibilidad.`,
        );
      if (glyphOverflow && !layout.overflow)
        warnings.add(
          `Los trazos de la fuente en «${region.id}» exceden la región y pueden quedar recortados. Amplía la zona o reduce la fuente.`,
        );
      context.restore();
    }
    return { canvas, warnings: [...warnings] };
  } finally {
    if ("close" in background) background.close();
  }
}

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error("No se pudo generar el PNG del diseño.")),
        "image/png",
      );
    } catch {
      reject(new Error("El navegador no pudo exportar el diseño a PNG."));
    }
  });
}

export async function downloadDesignPng(
  canvas: HTMLCanvasElement,
  filename: string,
): Promise<void> {
  const blob = await pngBlob(canvas);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const clean =
    filename
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
      .replace(/[. ]+$/g, "")
      .slice(0, 180) || "invitacion";
  link.download = clean.toLowerCase().endsWith(".png") ? clean : clean + ".png";
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Call directly from the click handler: the popup opens before any await. */
export async function printDesign(
  canvas: HTMLCanvasElement,
  template: Pick<DesignTemplate, "name" | "printWidthMm" | "printHeightMm">,
): Promise<void> {
  const width = Number(template.printWidthMm),
    height = Number(template.printHeightMm);
  if (![width, height].every((value) => Number.isFinite(value) && value > 0))
    throw new Error("Define un tamaño de impresión válido en milímetros.");
  const popup = window.open("", "_blank", "popup");
  if (!popup)
    throw new Error(
      "El navegador bloqueó la ventana de impresión. Permite las ventanas emergentes y vuelve a pulsar Imprimir.",
    );
  let url: string | null = null;
  try {
    if (popup.closed)
      throw new Error(
        "La ventana de impresión se cerró antes de preparar el diseño.",
      );
    const doc = popup.document;
    doc.open();
    doc.write(
      '<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body></body></html>',
    );
    doc.close();
    doc.title = template.name;
    const style = doc.createElement("style");
    style.textContent = `@page{size:${width}mm ${height}mm;margin:0}html,body{margin:0;padding:0;width:${width}mm;height:${height}mm;background:white}body{overflow:hidden}img{display:block;width:${width}mm;height:${height}mm;object-fit:contain}p{font:16px sans-serif;padding:16px}@media print{p{display:none}}`;
    doc.head.append(style);
    const notice = doc.createElement("p");
    notice.textContent = "Preparando el diseño para imprimir…";
    doc.body.append(notice);
    const blob = await pngBlob(canvas);
    if (popup.closed)
      throw new Error(
        "La ventana de impresión se cerró antes de preparar el diseño.",
      );
    url = URL.createObjectURL(blob);
    const image = doc.createElement("img");
    image.alt = template.name;
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearInterval(closed);
        clearTimeout(timeout);
        image.onload = null;
        image.onerror = null;
        error ? reject(error) : resolve();
      };
      const closed = setInterval(() => {
        if (popup.closed)
          finish(
            new Error(
              "La ventana de impresión se cerró antes de cargar el diseño.",
            ),
          );
      }, 100);
      const timeout = setTimeout(
        () =>
          finish(
            new Error(
              "La imagen tardó demasiado en cargarse para imprimir. Vuelve a intentarlo.",
            ),
          ),
        20_000,
      );
      image.onload = () => finish();
      image.onerror = () =>
        finish(
          new Error("No se pudo cargar el diseño en la ventana de impresión."),
        );
      image.src = url!;
      doc.body.append(image);
    });
    notice.remove();
    if (popup.closed)
      throw new Error("La ventana de impresión se cerró antes de imprimir.");
    const imageUrl = url;
    popup.addEventListener("afterprint", () => URL.revokeObjectURL(imageUrl!), {
      once: true,
    });
    setTimeout(() => URL.revokeObjectURL(imageUrl!), 60_000);
    popup.focus();
    popup.print();
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    if (!popup.closed) popup.close();
    throw error;
  }
}
