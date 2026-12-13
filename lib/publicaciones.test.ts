import { describe, expect, it } from "vitest";
import { conectores } from "./conectores-publicidad";
import {
  LARGO_TITULO_ML,
  REGLAS_POR_DEFECTO,
  claveIdempotencia,
  faltantesParaPublicar,
  generarTextos,
  validarCampania,
  validarVideo,
  type ReglasAgencia,
} from "./publicaciones";
import type { Vehiculo } from "./vehiculos";

const auto = {
  id: "v1", codigo: "V-1", marca: "Toyota", modelo: "Hilux", version: "SRX 4x4", anio: 2021, km: 54000, color: "Blanco",
  patente: "AB123CD", chasis: null, motor: null, precio: 38000000, costo: 31000000, moneda: "ARS", estado: "disponible",
  ingreso: 0, notas: null,
} as unknown as Vehiculo;

const reglas: ReglasAgencia = { presupuestoDiarioMaximo: 10000, gastoTotalMaximo: 70000, diasMaximos: 7, autoActivar: false };

describe("textos comerciales", () => {
  it("usan solo datos de la ficha y nunca el costo", () => {
    const t = generarTextos(auto);
    const todo = JSON.stringify(t);
    expect(todo).toContain("Hilux");
    expect(todo).toContain("54.000 km");
    expect(todo).not.toContain("31000000");
    expect(todo).not.toContain("31.000.000");
    expect(t.titulo.length).toBeLessThanOrEqual(LARGO_TITULO_ML);
  });
  it("no inventa datos que faltan", () => {
    const t = generarTextos({ ...auto, km: null, precio: null, color: null });
    expect(JSON.stringify(t)).not.toMatch(/km|\$|USD|Color/);
    expect(t.destacados).toEqual([]);
  });
  it("no promete garantía ni estado mecánico", () => {
    expect(JSON.stringify(generarTextos(auto)).toLowerCase()).not.toMatch(/garant|impecable|sin detalles|excelente estado/);
  });
});

describe("faltantes", () => {
  it("pide lo que falta y exige disponibilidad", () => {
    expect(faltantesParaPublicar(auto, 1)).toEqual([]);
    expect(faltantesParaPublicar(auto, 0)).toContain("al menos una foto");
    expect(faltantesParaPublicar({ ...auto, estado: "vendido" }, 3)).toContain("que el vehículo esté disponible");
    expect(faltantesParaPublicar({ ...auto, km: null, precio: null }, 3)).toEqual(["kilometraje", "precio"]);
  });
});

describe("límites de gasto", () => {
  it("sin límites autorizados no se gasta nada", () => {
    const v = validarCampania({ objetivo: "whatsapp", presupuestoDiario: 1000, dias: 3 }, REGLAS_POR_DEFECTO);
    expect(v.ok).toBe(false);
  });
  it("acepta dentro de los límites y calcula el total", () => {
    expect(validarCampania({ objetivo: "whatsapp", presupuestoDiario: 5000, dias: 7 }, reglas)).toEqual({ ok: true, total: 35000 });
  });
  it("rechaza exceso diario, de duración y de total", () => {
    const v = validarCampania({ objetivo: "whatsapp", presupuestoDiario: 20000, dias: 30 }, reglas);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.motivos.length).toBe(3);
  });
  it("rechaza valores absurdos", () => {
    for (const p of [{ presupuestoDiario: -1, dias: 2 }, { presupuestoDiario: NaN, dias: 2 }, { presupuestoDiario: 100, dias: 0 }, { presupuestoDiario: 100, dias: 1.5 }]) {
      expect(validarCampania({ objetivo: "mostrar", ...p }, reglas).ok).toBe(false);
    }
    expect(validarCampania({ objetivo: "otro" as never, presupuestoDiario: 100, dias: 1 }, reglas).ok).toBe(false);
  });
});

describe("idempotencia y simulación", () => {
  it("la misma clave no duplica la publicación ni la campaña", async () => {
    const { ml, meta } = conectores();
    const t = generarTextos(auto);
    const clave = claveIdempotencia("ag1", "v1", "mercadolibre", t.titulo);
    const a = await ml.publicar({ clave, textos: t, vehiculoId: "v1", precio: 1 });
    const b = await ml.publicar({ clave, textos: t, vehiculoId: "v1", precio: 1 });
    expect(b.idExterno).toBe(a.idExterno);
    const k = claveIdempotencia("ag1", "v1", "meta", "x");
    const c1 = await meta.crearCampania({ clave: k, textos: t, objetivo: "whatsapp", presupuestoDiario: 1, dias: 1 });
    const c2 = await meta.crearCampania({ clave: k, textos: t, objetivo: "whatsapp", presupuestoDiario: 1, dias: 1 });
    expect(c2.idExterno).toBe(c1.idExterno);
  });
  it("las claves cambian por agencia", () => {
    expect(claveIdempotencia("ag1", "v1", "meta", "x")).not.toBe(claveIdempotencia("ag2", "v1", "meta", "x"));
  });
  it("todo resultado va marcado como simulado", async () => {
    const { ml, meta } = conectores();
    expect(ml.simulado && meta.simulado).toBe(true);
    const m = await meta.metricas("SIMULADO-CMP1");
    expect(m.simulado).toBe(true);
    const p = await ml.publicar({ clave: "z", textos: generarTextos(auto), vehiculoId: "v1", precio: 1 });
    expect(p.simulado).toBe(true);
    expect(p.idExterno.startsWith("SIMULADO")).toBe(true);
  });
});

describe("video", () => {
  it("valida tipo y tamaño", () => {
    expect(validarVideo("video/mp4", 1000)).toBeNull();
    expect(validarVideo("application/pdf", 1000)).not.toBeNull();
    expect(validarVideo("video/mp4", 0)).not.toBeNull();
    expect(validarVideo("video/mp4", 300 * 1024 * 1024)).not.toBeNull();
  });
});
