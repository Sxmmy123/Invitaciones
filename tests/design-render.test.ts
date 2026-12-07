import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fitText,
  printDesign,
  renderDesign,
  wrapText,
} from "../src/design-render";
import type { DesignTemplate, TextRegion } from "../src/design-model";
import { emptyInvitation, type Order } from "../src/model";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const order: Order = {
  id: "pedido",
  ownerId: "cliente",
  code: "INV-12345678",
  customerName: "Samuel Valencia",
  phone: "70000000",
  details: { ...emptyInvitation, graduate: "Ana María" },
  requestedQuantity: 100,
  confirmedQuantity: null,
  unitPriceCents: 0,
  depositCents: 0,
  status: "received",
  adminNotes: "",
  createdAt: null,
  updatedAt: null,
};
function region(overrides: Partial<TextRegion> = {}): TextRegion {
  return {
    id: "nombre",
    field: "graduate",
    originalText: "Nombre anterior",
    textTemplate: "",
    x: 10,
    y: 20,
    width: 20,
    height: 10,
    fontFamily: "serif",
    fontSize: 20,
    color: "#000000",
    backgroundColor: "#ffffff",
    align: "left",
    fontWeight: 400,
    italic: false,
    ...overrides,
  };
}
function template(regions: TextRegion[] = []): DesignTemplate {
  return {
    id: "diseno",
    createdBy: "admin",
    name: "Graduación",
    width: 1000,
    height: 500,
    printWidthMm: 200,
    printHeightMm: 100,
    originalPath: "original.png",
    backgroundPath: "fondo.png",
    fontAssets: [],
    regions,
  };
}
function canvasEnvironment() {
  const context = {
    font: "",
    fillStyle: "#000000",
    textAlign: "left",
    textBaseline: "top",
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    measureText: vi.fn((value: string) => ({
      width:
        Array.from(value).length *
        (Number(/([\d.]+)px/.exec(context.font)?.[1]) || 20) *
        0.5,
    })),
  };
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) };
  const background = { width: 1000, height: 500, close: vi.fn() };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => background),
  );
  const fonts = {
    ready: Promise.resolve(),
    add: vi.fn(),
    delete: vi.fn(),
    load: vi.fn(async () => []),
    check: vi.fn(() => false),
  };
  vi.stubGlobal("document", {
    createElement: vi.fn(() => canvas),
    fonts,
  });
  return { context, canvas, background, fonts };
}

describe("Texto de diseños sin redibujar el fondo", () => {
  it("respeta saltos y párrafos vacíos y reparte palabras largas sin perder caracteres", () => {
    const lines = wrapText(
      "Ana María\n\nABCDEFGHIJ",
      6,
      (value) => value.length,
    );
    expect(lines).toEqual(["Ana", "María", "", "ABCDEF", "GHIJ"]);
    expect(wrapText("A👨‍👩‍👧‍👦B", 1, () => 2)).toEqual(["A", "👨‍👩‍👧‍👦", "B"]);
  });

  it("reduce el tamaño para que un nombre largo quepa en ancho y alto sin deformarlo", () => {
    const measure = (value: string, size: number) => value.length * size * 0.5;
    const fitted = fitText("María Fernanda Valencia", 95, 42, 30, measure);
    expect(fitted.fontSize).toBeLessThan(30);
    expect(fitted.fontSize).toBeGreaterThan(8);
    expect(fitted.overflow).toBe(false);
    expect(fitted.lines.join(" ")).toBe("María Fernanda Valencia");
    expect(fitted.lines.length * fitted.lineHeight).toBeLessThanOrEqual(42.01);
    expect(
      fitted.lines.every((line) => measure(line, fitted.fontSize) <= 95.01),
    ).toBe(true);
  });

  it("detecta un rectángulo imposible y conserva el texto para advertir del recorte", () => {
    const fitted = fitText("Á", 2, 2, 20, () => 100);
    expect(fitted.overflow).toBe(true);
    expect(fitted.lines).toEqual(["Á"]);
    expect(() => fitText("Ana", 0, 20, 20, () => 10)).toThrow(
      /mayores que cero/,
    );
  });

  it("conserva la imagen nativa y sustituye el mismo dato en dos zonas, enmascarando solo la indicada", async () => {
    const { canvas, context, background } = canvasEnvironment();
    const result = await renderDesign(
      template([
        region(),
        region({ id: "otro-nombre", x: 60, backgroundColor: "" }),
      ]),
      order,
      { background: new Blob(["imagen"]), fonts: new Map() },
    );
    expect(result.canvas).toBe(canvas);
    expect(canvas.width).toBe(1000);
    expect(canvas.height).toBe(500);
    expect(context.drawImage).toHaveBeenCalledExactlyOnceWith(
      background,
      0,
      0,
      1000,
      500,
    );
    expect(context.fillRect).toHaveBeenCalledExactlyOnceWith(100, 100, 200, 50);
    expect(context.fillText).toHaveBeenCalledTimes(2);
    expect(context.fillText.mock.calls.map(([text, x]) => [text, x])).toEqual([
      ["Ana María", 100],
      ["Ana María", 600],
    ]);
    expect(result.warnings).toEqual([]);
    expect(background.close).toHaveBeenCalledOnce();
  });

  it("advierte cuando falta la fuente seleccionada en lugar de afirmar que se conserva", async () => {
    const { context } = canvasEnvironment();
    const design = template([region({ fontFamily: "Fuente subida" })]);
    design.fontAssets = [{ family: "Fuente subida", path: "fuente.ttf" }];
    const result = await renderDesign(design, order, {
      background: new Blob(["imagen"]),
      fonts: new Map(),
    });
    expect(
      result.warnings.some((warning) => /sustituirá por serif/.test(warning)),
    ).toBe(true);
    expect(context.font).toContain("serif");
    expect(context.fillText).toHaveBeenCalledOnce();
  });

  it("advierte si el archivo de fuente está dañado y permite revisar una sustitución explícita", async () => {
    canvasEnvironment();
    vi.stubGlobal(
      "FontFace",
      class {
        load() {
          return Promise.reject(new Error("Archivo inválido"));
        }
      },
    );
    const design = template([region({ fontFamily: "Fuente dañada" })]);
    design.fontAssets = [{ family: "Fuente dañada", path: "fuente.ttf" }];
    const result = await renderDesign(design, order, {
      background: new Blob(["imagen"]),
      fonts: new Map([["fuente.ttf", new Blob(["no es una fuente"])]]),
    });
    expect(
      result.warnings.some((warning) =>
        /Falló el archivo de fuente/.test(warning),
      ),
    ).toBe(true);
  });

  it("valida la fuente local una vez y dibuja con su familia nativa en lugar del alias", async () => {
    const { fonts, context } = canvasEnvironment();
    const loaded = { family: "InvitaLocal" };
    const load = vi.fn(async () => loaded);
    const construct = vi.fn();
    vi.stubGlobal(
      "FontFace",
      class {
        constructor() {
          construct();
        }
        load = load;
      },
    );
    const design = template([region({ fontFamily: "Arial" })]);
    const assets = {
      background: new Blob(["imagen"]),
      fonts: new Map<string, Blob>(),
    };
    await renderDesign(design, order, assets);
    await Promise.resolve();
    expect(fonts.delete).not.toHaveBeenCalled();
    expect(context.font).toContain('"Arial"');
    expect(context.font).not.toContain("InvitaLocal_");
    await renderDesign(design, order, assets);
    expect(construct).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledOnce();
    expect(fonts.add).toHaveBeenCalledExactlyOnceWith(loaded);
    expect(fonts.delete).not.toHaveBeenCalled();
  });
});

describe("Impresión con apertura inmediata", () => {
  it("informa de un popup bloqueado antes de intentar convertir el canvas", async () => {
    const open = vi.fn(() => null);
    const toBlob = vi.fn();
    vi.stubGlobal("window", { open });
    const printing = printDesign(
      { toBlob } as unknown as HTMLCanvasElement,
      template(),
    );
    expect(open).toHaveBeenCalledOnce();
    expect(toBlob).not.toHaveBeenCalled();
    await expect(printing).rejects.toThrow(/bloqueó la ventana/);
  });

  it("rechaza una ventana cerrada antes de preparar el documento", async () => {
    vi.stubGlobal("window", { open: vi.fn(() => ({ closed: true })) });
    await expect(
      printDesign({} as HTMLCanvasElement, template()),
    ).rejects.toThrow(/se cerró/);
  });
});
