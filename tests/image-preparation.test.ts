import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fitImageDimensions,
  imageLimits,
  prepareDesignImage,
} from "../src/image-preparation";

function png(width: number, height: number) {
  const bytes = new Uint8Array(45),
    view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  view.setUint32(8, 13);
  bytes.set(new TextEncoder().encode("IHDR"), 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 6;
  bytes.set(new TextEncoder().encode("IEND"), 37);
  return new File([bytes], "invitacion.png", { type: "image/png" });
}
function exif(orientation: number) {
  const bytes = new Uint8Array(32),
    view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("Exif\0\0"));
  bytes[6] = bytes[7] = 0x49;
  view.setUint16(8, 42, true);
  view.setUint32(10, 8, true);
  view.setUint16(14, 1, true);
  view.setUint16(16, 0x0112, true);
  view.setUint16(18, 3, true);
  view.setUint32(20, 1, true);
  view.setUint16(24, orientation, true);
  return bytes;
}
function jpeg(orientation: number) {
  const segment = (marker: number, payload: Uint8Array) => {
    const bytes = new Uint8Array(payload.length + 4),
      view = new DataView(bytes.buffer);
    bytes.set([255, marker]);
    view.setUint16(2, payload.length + 2);
    bytes.set(payload, 4);
    return bytes;
  };
  const sof = new Uint8Array(15),
    view = new DataView(sof.buffer);
  sof[0] = 8;
  view.setUint16(1, 300);
  view.setUint16(3, 400);
  sof[5] = 3;
  return new File(
    [
      new Uint8Array([255, 216]),
      segment(0xe1, exif(orientation)),
      segment(
        0xe1,
        new TextEncoder().encode("http://ns.adobe.com/xap/1.0/\0XMP"),
      ),
      segment(0xc0, sof),
      new Uint8Array([255, 217]),
    ],
    "foto.jpg",
    { type: "image/jpeg" },
  );
}
function webpWithLateExif() {
  const chunk = (name: string, payload: Uint8Array) => {
    const bytes = new Uint8Array(8 + payload.length + (payload.length % 2));
    bytes.set(new TextEncoder().encode(name));
    new DataView(bytes.buffer).setUint32(4, payload.length, true);
    bytes.set(payload, 8);
    return bytes;
  };
  const extended = new Uint8Array(10);
  extended[0] = 8;
  extended[4] = 399 & 255;
  extended[5] = 399 >> 8;
  extended[7] = 299 & 255;
  extended[8] = 299 >> 8;
  const pixels = new Uint8Array(1024 * 1024 + 20);
  pixels.set([157, 1, 42], 3);
  new DataView(pixels.buffer).setUint16(6, 400, true);
  new DataView(pixels.buffer).setUint16(8, 300, true);
  const chunks = [
    chunk("VP8X", extended),
    chunk("VP8 ", pixels),
    chunk("EXIF", exif(6)),
  ];
  const header = new Uint8Array(12);
  header.set(new TextEncoder().encode("RIFF"));
  new DataView(header.buffer).setUint32(
    4,
    4 + chunks.reduce((n, b) => n + b.length, 0),
    true,
  );
  header.set(new TextEncoder().encode("WEBP"), 8);
  return new File([header, ...chunks], "foto.webp", { type: "image/webp" });
}
function encoded(type: string, size = 7) {
  const blob = new Blob(["encoded"], { type });
  Object.defineProperty(blob, "size", { value: size });
  return blob;
}
type MockCanvas = {
  width: number;
  height: number;
  getContext: ReturnType<typeof vi.fn>;
  toBlob: ReturnType<typeof vi.fn>;
};
let canvases: MockCanvas[],
  close: ReturnType<typeof vi.fn>,
  bitmap: ReturnType<typeof vi.fn>;
let encode: (canvas: MockCanvas, type: string, quality?: number) => Blob | null;
let draw: (canvas: MockCanvas) => void;
beforeEach(() => {
  canvases = [];
  close = vi.fn();
  draw = () => {};
  encode = (_canvas, type) => encoded(type);
  bitmap = vi.fn(async (_file: File, options?: ImageBitmapOptions) => ({
    width: options?.resizeWidth ?? 1200,
    height: options?.resizeHeight ?? 800,
    close,
  }));
  vi.stubGlobal("createImageBitmap", bitmap);
  vi.stubGlobal("document", {
    createElement: vi.fn(() => {
      const canvas: MockCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(),
        toBlob: vi.fn(),
      };
      const context = {
        drawImage: vi.fn(() => draw(canvas)),
        fillRect: vi.fn(),
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
      };
      canvas.getContext.mockReturnValue(context);
      canvas.toBlob.mockImplementation(
        (callback: BlobCallback, type: string, quality?: number) =>
          callback(encode(canvas, type, quality)),
      );
      canvases.push(canvas);
      return canvas;
    }),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Límites enteros y proporción de imágenes", () => {
  it.each([
    [400, 300],
    [6000, 10000],
    [20001, 100],
    [6325, 6325],
    [8000, 6000],
    [100000, 100000],
    [20000, 2000],
    [1, 1],
  ])(
    "ajusta %i×%i sin ampliar ni superar el límite tras redondear",
    (width, height) => {
      const output = fitImageDimensions(width, height);
      expect(output.width).toBeLessThanOrEqual(
        Math.min(width, imageLimits.side),
      );
      expect(output.height).toBeLessThanOrEqual(
        Math.min(height, imageLimits.side),
      );
      expect(output.width * output.height).toBeLessThanOrEqual(
        imageLimits.pixels,
      );
      expect(
        Math.abs(output.width / width - output.height / height),
      ).toBeLessThanOrEqual(2 / Math.min(width, height));
      expect(output.width).toBeGreaterThan(0);
      expect(output.height).toBeGreaterThan(0);
    },
  );
  it("conserva exactamente las dimensiones que ya caben y rechaza dimensiones ilegibles", () => {
    expect(fitImageDimensions(1200, 800)).toEqual({ width: 1200, height: 800 });
    for (const dimensions of [
      [0, 1],
      [NaN, 10],
      [1.5, 10],
      [-1, 10],
    ])
      expect(() =>
        fitImageDimensions(...(dimensions as [number, number])),
      ).toThrow();
  });
});

describe("Preparación local antes de subir", () => {
  it("devuelve el mismo File válido sin recodificar y libera el bitmap", async () => {
    const file = png(1200, 800),
      result = await prepareDesignImage(file);
    expect(result).toEqual({
      file,
      width: 1200,
      height: 800,
      originalWidth: 1200,
      originalHeight: 800,
      converted: false,
    });
    expect(result.file).toBe(file);
    expect(canvases).toHaveLength(0);
    expect(close).toHaveBeenCalledOnce();
  });
  it("pide al decoder el tamaño limitado y libera todos los canvas", async () => {
    const result = await prepareDesignImage(png(10000, 6000));
    const expected = fitImageDimensions(10000, 6000);
    expect(result).toMatchObject({
      ...expected,
      originalWidth: 10000,
      originalHeight: 6000,
      converted: true,
    });
    expect(bitmap.mock.calls[0][1]).toMatchObject({
      resizeWidth: expected.width,
      resizeHeight: expected.height,
      imageOrientation: "from-image",
      resizeQuality: "high",
    });
    expect(close).toHaveBeenCalledOnce();
    expect(canvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);
  });
  it("normaliza EXIF6 aunque un APP1 XMP venga después", async () => {
    const result = await prepareDesignImage(jpeg(6));
    expect(result).toMatchObject({
      width: 300,
      height: 400,
      originalWidth: 300,
      originalHeight: 400,
      converted: true,
    });
    expect(result.file.type).toBe("image/jpeg");
    expect(result.file.name).toMatch(/\.jpg$/);
    expect(bitmap.mock.calls[0][1]).toMatchObject({
      resizeWidth: 300,
      resizeHeight: 400,
      imageOrientation: "from-image",
    });
  });
  it("encuentra EXIF WebP después de un chunk mayor que la ventana de cabecera", async () => {
    const file = webpWithLateExif(),
      slice = vi.spyOn(file, "slice");
    const result = await prepareDesignImage(file);
    expect(result).toMatchObject({ width: 300, height: 400, converted: true });
    expect(
      slice.mock.calls.some(([start]) => Number(start) > 1024 * 1024),
    ).toBe(true);
    expect(
      slice.mock.calls.every(
        ([start, end]) => Number(end) - Number(start) <= 1024 * 1024,
      ),
    ).toBe(true);
  });
  it("acepta entradas mayores que20MiB y comprime sin JPEG ni fondo opaco", async () => {
    const file = png(3000, 2000);
    Object.defineProperty(file, "size", { value: imageLimits.bytes + 1 });
    const requests: { type: string; quality?: number }[] = [];
    encode = (_canvas, type, quality) => {
      requests.push({ type, quality });
      return encoded(
        type,
        type === "image/png" || Number(quality) > 0.9
          ? imageLimits.bytes + 1
          : 10,
      );
    };
    const result = await prepareDesignImage(file);
    expect(result).toMatchObject({
      width: 3000,
      height: 2000,
      converted: true,
    });
    expect(result.file.type).toBe("image/webp");
    expect(result.file.name).toMatch(/\.webp$/);
    expect(result.file.size).toBeLessThanOrEqual(imageLimits.bytes);
    expect(requests.some((r) => r.type === "image/jpeg")).toBe(false);
    expect(
      requests.some(
        (r) =>
          r.type === "image/webp" &&
          Number(r.quality) > 0.85 &&
          Number(r.quality) <= 0.9,
      ),
    ).toBe(true);
    expect(canvases[0].getContext().fillRect).not.toHaveBeenCalled();
  });
  it("usa MIME y extensión reales si WebP no está disponible y reduce solo cuando hace falta", async () => {
    const file = webpWithLateExif();
    Object.defineProperty(file, "size", { value: imageLimits.bytes + 1 });
    encode = (canvas) =>
      encoded("image/png", canvas.width * canvas.height * 300);
    const result = await prepareDesignImage(file);
    expect(result.converted).toBe(true);
    expect(result.file.type).toBe("image/png");
    expect(result.file.name).toMatch(/\.png$/);
    expect(result.width * result.height).toBeLessThan(300 * 400);
    expect(result.file.size).toBeLessThanOrEqual(imageLimits.bytes);
    expect(canvases.length).toBeGreaterThan(1);
  });
  it("recodifica un archivo decodificable cuya firma no corresponde a PNG", async () => {
    const file = new File(["GIF89a"], "renombrado.png", { type: "image/png" });
    const result = await prepareDesignImage(file);
    expect(result.converted).toBe(true);
    expect(result.file).not.toBe(file);
    expect(result.file.type).toBe("image/png");
    expect(canvases).toHaveLength(1);
  });
  it("conserva alpha al convertir un archivo renombrado JPG cuya firma no confirma un JPEG opaco", async () => {
    const file = new File(["GIF89a"], "renombrado.jpg", { type: "image/jpeg" });
    const result = await prepareDesignImage(file);
    expect(result.converted).toBe(true);
    expect(result.file.type).toBe("image/png");
    expect(result.file.name).toMatch(/\.png$/);
    expect(
      canvases[0].toBlob.mock.calls.every(([, type]) => type !== "image/jpeg"),
    ).toBe(true);
  });
  it("reduce más en dispositivos cuyo canvas no admite40MP", async () => {
    draw = (canvas) => {
      if (canvas.width * canvas.height > 16_000_000)
        throw new Error("Canvas demasiado grande");
    };
    const result = await prepareDesignImage(png(10000, 6000));
    expect(result.width * result.height).toBeLessThanOrEqual(16_000_000);
    expect(canvases.length).toBeGreaterThan(1);
    expect(canvases.every((c) => !c.width && !c.height)).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });
  it("libera objectURL al usar el decoder HTML y muestra un error para archivos corruptos", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const create = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:prueba"),
      revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let fail = false;
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 640;
        naturalHeight = 480;
        decoding = "";
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(value: string) {
          if (value)
            queueMicrotask(() => (fail ? this.onerror?.() : this.onload?.()));
        }
      },
    );
    expect((await prepareDesignImage(png(640, 480))).converted).toBe(false);
    expect(create).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledOnce();
    fail = true;
    await expect(
      prepareDesignImage(
        new File(["corrupto"], "mal.png", { type: "image/png" }),
      ),
    ).rejects.toThrow("No se pudo leer la imagen");
    expect(revoke).toHaveBeenCalledTimes(2);
  });
});
