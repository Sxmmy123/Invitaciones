export const imageLimits = {
  pixels: 40_000_000,
  side: 20_000,
  bytes: 20 * 1024 * 1024,
} as const;

type Dimensions = { width: number; height: number };
type ImageMime = "image/png" | "image/jpeg" | "image/webp";
type Metadata = Dimensions & { mime: ImageMime; orientation: number };
export interface PreparedDesignImage extends Dimensions {
  file: File;
  converted: boolean;
  originalWidth: number;
  originalHeight: number;
}
const mimeExtensions: Record<ImageMime, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const extensionMimes: Record<string, ImageMime> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** Round to the closest aspect ratio while enforcing both integer pixel limits. */
export function fitImageDimensions(width: number, height: number): Dimensions {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1
  )
    throw new Error("La imagen no tiene dimensiones válidas.");
  const scale = Math.min(
    1,
    imageLimits.side / width,
    imageLimits.side / height,
    Math.sqrt(imageLimits.pixels / (width * height)),
  );
  let w = Math.min(
    width,
    imageLimits.side,
    Math.max(1, Math.round(width * scale)),
  );
  let h = Math.min(
    height,
    imageLimits.side,
    Math.max(1, Math.round(height * scale)),
  );
  if (w * h > imageLimits.pixels) {
    const choices = [
      { width: Math.max(1, Math.floor(imageLimits.pixels / h)), height: h },
      { width: w, height: Math.max(1, Math.floor(imageLimits.pixels / w)) },
    ];
    choices.sort(
      (a, b) =>
        Math.abs(Math.log(a.width / a.height / (width / height))) -
        Math.abs(Math.log(b.width / b.height / (width / height))),
    );
    ({ width: w, height: h } = choices[0]);
  }
  return { width: w, height: h };
}

function exifOrientation(bytes: Uint8Array): number {
  try {
    const start =
      String.fromCharCode(...bytes.subarray(0, 6)) === "Exif\0\0" ? 6 : 0;
    const view = new DataView(
      bytes.buffer,
      bytes.byteOffset + start,
      bytes.byteLength - start,
    );
    const little = view.getUint16(0) === 0x4949;
    if (
      (!little && view.getUint16(0) !== 0x4d4d) ||
      view.getUint16(2, little) !== 42
    )
      return 1;
    const directory = view.getUint32(4, little),
      count = view.getUint16(directory, little);
    for (let i = 0; i < count; i++) {
      const entry = directory + 2 + i * 12;
      if (
        view.getUint16(entry, little) === 0x0112 &&
        view.getUint16(entry + 2, little) === 3 &&
        view.getUint32(entry + 4, little) === 1
      ) {
        const value = view.getUint16(entry + 8, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
  } catch {
    /* Missing or damaged optional EXIF does not prevent browser decoding. */
  }
  return 1;
}

async function metadata(file: File): Promise<Metadata | null> {
  try {
    // Inspect headers without copying a large input file into JavaScript memory.
    const bytes = new Uint8Array(
      await file.slice(0, 1024 * 1024).arrayBuffer(),
    );
    const view = new DataView(bytes.buffer);
    const ascii = (offset: number, count: number) =>
      String.fromCharCode(...bytes.subarray(offset, offset + count));
    let result: Metadata | null = null;
    if (bytes.length >= 26 && ascii(0, 8) === "\x89PNG\r\n\x1a\n") {
      result = {
        width: view.getUint32(16),
        height: view.getUint32(20),
        mime: "image/png",
        orientation: 1,
      };
      result.orientation = await chunkOrientation(file, bytes, "png");
    } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      let orientation = 1;
      for (let offset = 2; offset + 4 <= bytes.length;) {
        if (bytes[offset] !== 0xff) break;
        let marker = bytes[++offset];
        while (marker === 0xff) marker = bytes[++offset];
        offset++;
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
        const size = view.getUint16(offset);
        if (size < 2 || offset + size > bytes.length) break;
        if (marker === 0xe1 && ascii(offset + 2, 6) === "Exif\0\0")
          orientation = exifOrientation(
            bytes.subarray(offset + 2, offset + size),
          );
        if (
          [
            0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
            0xce, 0xcf,
          ].includes(marker)
        )
          result = {
            width: view.getUint16(offset + 5),
            height: view.getUint16(offset + 3),
            mime: "image/jpeg",
            orientation,
          };
        offset += size;
      }
      if (result) result.orientation = orientation;
    } else if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
      let orientation = 1;
      for (let offset = 12; offset + 8 <= bytes.length;) {
        const type = ascii(offset, 4),
          size = view.getUint32(offset + 4, true),
          data = offset + 8;
        if (type === "VP8X" && size >= 10 && data + 10 <= bytes.length) {
          const uint24 = (at: number) =>
            bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
          result = {
            width: uint24(data + 4) + 1,
            height: uint24(data + 7) + 1,
            mime: "image/webp",
            orientation,
          };
        } else if (
          type === "VP8 " &&
          size >= 10 &&
          data + 10 <= bytes.length &&
          ascii(data + 3, 3) === "\x9d\x01\x2a"
        ) {
          result = {
            width: view.getUint16(data + 6, true) & 0x3fff,
            height: view.getUint16(data + 8, true) & 0x3fff,
            mime: "image/webp",
            orientation,
          };
        } else if (
          type === "VP8L" &&
          size >= 5 &&
          data + 5 <= bytes.length &&
          bytes[data] === 0x2f
        ) {
          result = {
            width: 1 + (bytes[data + 1] | ((bytes[data + 2] & 0x3f) << 8)),
            height:
              1 +
              ((bytes[data + 2] >> 6) |
                (bytes[data + 3] << 2) |
                ((bytes[data + 4] & 15) << 10)),
            mime: "image/webp",
            orientation,
          };
        } else if (type === "EXIF" && data + size <= bytes.length)
          orientation = exifOrientation(bytes.subarray(data, data + size));
        if (data + size > bytes.length) break;
        offset = data + size + (size % 2);
      }
      if (result)
        result.orientation = await chunkOrientation(file, bytes, "webp");
    }
    if (!result || result.width < 1 || result.height < 1) return null;
    if (result.orientation >= 5)
      [result.width, result.height] = [result.height, result.width];
    return result;
  } catch {
    return null;
  }
}

async function chunkOrientation(
  file: File,
  prefix: Uint8Array,
  format: "png" | "webp",
) {
  // EXIF may follow a many-megabyte IDAT/VP8 chunk. Skip payloads instead of decoding/copying them.
  try {
    for (
      let offset = format === "png" ? 8 : 12, count = 0;
      offset + 8 <= file.size && count < 1024;
      count++
    ) {
      const header =
        offset + 8 <= prefix.length
          ? prefix.subarray(offset, offset + 8)
          : new Uint8Array(await file.slice(offset, offset + 8).arrayBuffer());
      if (header.length < 8) break;
      const view = new DataView(
        header.buffer,
        header.byteOffset,
        header.byteLength,
      );
      const size = view.getUint32(format === "png" ? 0 : 4, format === "webp");
      const type = String.fromCharCode(
        ...header.subarray(format === "png" ? 4 : 0, format === "png" ? 8 : 4),
      );
      if (offset + 8 + size > file.size) break;
      if (type === (format === "png" ? "eXIf" : "EXIF")) {
        const start = offset + 8;
        const bytes =
          start + size <= prefix.length
            ? prefix.subarray(start, start + size)
            : new Uint8Array(
                await file
                  .slice(start, start + Math.min(size, 1024 * 1024))
                  .arrayBuffer(),
              );
        return exifOrientation(bytes);
      }
      if (type === "IEND") break;
      offset += 8 + size + (format === "png" ? 4 : size % 2);
    }
  } catch {
    /* Optional metadata may be damaged; the image decoder remains authoritative. */
  }
  return 1;
}

async function decode(file: File, size?: Dimensions) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
        ...(size
          ? {
              resizeWidth: size.width,
              resizeHeight: size.height,
              resizeQuality: "high" as const,
            }
          : {}),
      });
      return {
        source: bitmap as CanvasImageSource,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      /* Safari and some codecs need the HTML image decoder instead. */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(
          new Error(
            "No se pudo leer la imagen. Prueba otra copia PNG, JPG o WebP.",
          ),
        );
      image.src = url;
    });
    return {
      source: image as CanvasImageSource,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => {
        image.src = "";
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function newCanvas(size: Dimensions) {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) {
    canvas.width = canvas.height = 0;
    throw new Error(
      "Este navegador no puede convertir la imagen. Prueba desde otro navegador.",
    );
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}
function drawCanvas(source: CanvasImageSource, initial: Dimensions) {
  let size = initial;
  for (let attempt = 0; attempt < 10; attempt++) {
    let next: ReturnType<typeof newCanvas> | undefined;
    try {
      next = newCanvas(size);
      next.context.drawImage(source, 0, 0, size.width, size.height);
      return next.canvas;
    } catch {
      if (next) next.canvas.width = next.canvas.height = 0;
      if (size.width === 1 && size.height === 1) break;
      size = {
        width: Math.max(1, Math.floor(size.width * 0.7)),
        height: Math.max(1, Math.floor(size.height * 0.7)),
      };
    }
  }
  throw new Error(
    "Este navegador no pudo preparar la imagen. Prueba desde otro navegador.",
  );
}
function encode(
  canvas: HTMLCanvasElement,
  mime: ImageMime,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(resolve, mime, quality);
    } catch {
      resolve(null);
    }
  });
}
function outputFile(blob: Blob, input: File): File {
  const mime = blob.type as ImageMime;
  const basename = input.name.replace(/\.[^.]*$/, "") || "imagen";
  return new File([blob], `${basename}.${mimeExtensions[mime]}`, {
    type: mime,
    lastModified: input.lastModified,
  });
}

export async function prepareDesignImage(
  file: File,
): Promise<PreparedDesignImage> {
  const header = await metadata(file);
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const mime =
    header?.mime ||
    extensionMimes[extension] ||
    (file.type in mimeExtensions ? (file.type as ImageMime) : undefined);
  if (!mime)
    throw new Error(
      "No se pudo convertir este archivo. Usa una imagen PNG, JPG o WebP.",
    );
  let decoded: Awaited<ReturnType<typeof decode>> | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    decoded = await decode(
      file,
      header ? fitImageDimensions(header.width, header.height) : undefined,
    );
    const originalWidth = header?.width ?? decoded.width,
      originalHeight = header?.height ?? decoded.height;
    const size = fitImageDimensions(originalWidth, originalHeight);
    if (
      header &&
      size.width === originalWidth &&
      size.height === originalHeight &&
      file.size <= imageLimits.bytes &&
      (header?.orientation ?? 1) === 1
    ) {
      const unchanged =
        extensionMimes[extension] === mime && file.type === mime;
      const prepared = unchanged
        ? file
        : outputFile(new Blob([file], { type: mime }), file);
      return {
        file: prepared,
        ...size,
        converted: !unchanged,
        originalWidth,
        originalHeight,
      };
    }
    canvas = drawCanvas(decoded.source, size);
    decoded.release();
    decoded = undefined;
    // Alpha is retained for PNG/WebP. JPEG is used only for an opaque JPEG source.
    const opaqueJpeg = header?.mime === "image/jpeg";
    const preferred: ImageMime[] = opaqueJpeg
      ? ["image/jpeg"]
      : mime !== "image/webp"
        ? ["image/png", "image/webp"]
        : ["image/webp", "image/png"];
    const unsupported = new Set<ImageMime>();
    const usable = (blob: Blob | null): blob is Blob =>
      !!blob &&
      blob.size > 0 &&
      blob.type in mimeExtensions &&
      (opaqueJpeg || blob.type !== "image/jpeg");
    for (let round = 0; round < 12; round++) {
      let smallest = Infinity;
      for (const format of preferred) {
        if (unsupported.has(format)) continue;
        const high = await encode(
          canvas,
          format,
          format === "image/png" ? undefined : 1,
        );
        if (!usable(high)) {
          unsupported.add(format);
          continue;
        }
        smallest = Math.min(smallest, high.size);
        if (high.size <= imageLimits.bytes)
          return {
            file: outputFile(high, file),
            width: canvas.width,
            height: canvas.height,
            converted: true,
            originalWidth,
            originalHeight,
          };
        if (high.type !== format) {
          unsupported.add(format);
          continue;
        }
        if (format === "image/png") continue;
        let lowQuality = 0.82,
          highQuality = 1;
        let best = await encode(canvas, format, lowQuality);
        if (!usable(best)) continue;
        smallest = Math.min(smallest, best.size);
        if (best.size > imageLimits.bytes) continue;
        for (let attempt = 0; attempt < 4; attempt++) {
          const quality = (lowQuality + highQuality) / 2;
          const candidate = await encode(canvas, format, quality);
          if (
            usable(candidate) &&
            candidate.size <= imageLimits.bytes &&
            candidate.type in mimeExtensions
          ) {
            best = candidate;
            lowQuality = quality;
          } else highQuality = quality;
        }
        return {
          file: outputFile(best, file),
          width: canvas.width,
          height: canvas.height,
          converted: true,
          originalWidth,
          originalHeight,
        };
      }
      if (canvas.width === 1 && canvas.height === 1) break;
      const factor = Number.isFinite(smallest)
        ? Math.min(
            0.95,
            Math.max(0.2, Math.sqrt(imageLimits.bytes / smallest) * 0.96),
          )
        : 0.7;
      const nextSize = {
        width: Math.max(1, Math.floor(canvas.width * factor)),
        height: Math.max(1, Math.floor(canvas.height * factor)),
      };
      const next = drawCanvas(canvas, nextSize);
      canvas.width = canvas.height = 0;
      canvas = next;
      // A browser may fall back to PNG when WebP is unsupported; retry that encoder at the smaller size.
      if (unsupported.size === preferred.length) unsupported.clear();
    }
    throw new Error(
      "Este navegador no pudo comprimir la imagen. Prueba guardarla como PNG, JPG o WebP desde otro editor.",
    );
  } catch (error) {
    if (
      error instanceof Error &&
      /imagen|navegador|archivo/i.test(error.message)
    )
      throw error;
    throw new Error(
      "No se pudo leer o convertir la imagen. Prueba otra copia PNG, JPG o WebP.",
    );
  } finally {
    decoded?.release();
    if (canvas) canvas.width = canvas.height = 0;
  }
}
