import { describe, expect, it } from "vitest";
import { crearLead } from "./negocio";
import { proximaAccion, seguimientoDeOportunidades, ultimoContacto } from "./seguimiento";
import type { Bd, Lead } from "./tipos";

const AHORA = new Date("2026-11-11T09:00:00Z");
const T = AHORA.getTime();
const DIA = 86_400_000;
let n = 0;
function lead(c: Partial<Lead> = {}): Lead {
  n += 1;
  return crearLead({ perfilId: "p", perfilNombre: "P", nombre: `Cliente ${n}`, telefono: `3460001${String(n).padStart(4, "0")}`, origen: "whatsapp", creadoEn: T - 10 * DIA, estado: "conversacion", ...c });
}
const bd = (ls: Lead[]): Bd => ({ leads: Object.fromEntries(ls.map((l) => [l.id, l])), reservas: [], ajustes: { leadsPrueba: false }, proyectos: [] });
const msg = (ts: number) => ({ id: `m${ts}`, de: "cliente" as const, texto: "hola", ts });
const motivos = (ls: Lead[], v: Parameters<typeof seguimientoDeOportunidades>[1] = []) => seguimientoDeOportunidades(bd(ls), v, AHORA).map((f) => `${f.nombre}:${f.motivo}`);

describe("próxima acción", () => {
  it("una visita futura gana a las tareas; una pasada no cuenta", () => {
    const futura = lead({ visita: { id: "2026-11-13T10:00", texto: "vie 13 a las 10:00" }, tareas: [{ id: "t", texto: "Llamar", hecha: false, ts: 0 }] });
    expect(proximaAccion(futura, T)).toMatchObject({ tipo: "visita", fecha: "2026-11-13" });
    const pasada = lead({ visita: { id: "2026-11-01T10:00", texto: "x" } });
    expect(proximaAccion(pasada, T)).toBeNull();
  });
  it("entre varias tareas toma la de fecha más cercana; las sin fecha van al final; las hechas no cuentan", () => {
    const l = lead({
      tareas: [
        { id: "a", texto: "sin fecha", hecha: false, ts: 0 },
        { id: "b", texto: "tarde", vence: "2026-12-01", hecha: false, ts: 0 },
        { id: "c", texto: "pronto", vence: "2026-11-12", hecha: false, ts: 0 },
        { id: "d", texto: "hecha", vence: "2026-11-01", hecha: true, ts: 0 },
      ],
    });
    expect(proximaAccion(l, T)).toEqual({ tipo: "tarea", texto: "pronto", fecha: "2026-11-12" });
  });
  it("el último contacto es el último mensaje, o la última actualización si no hay", () => {
    expect(ultimoContacto(lead({ mensajes: [msg(T - 5 * DIA), msg(T - 3 * DIA)] }))).toBe(T - 3 * DIA);
    expect(ultimoContacto(lead({ actualizadoEn: T - 7 * DIA }))).toBe(T - 7 * DIA);
  });
});

describe("oportunidades que se enfrían", () => {
  it("sin próxima acción y 2+ días sin contacto: se marca; con tarea o con contacto reciente, no", () => {
    const frio = lead({ nombre: "Frío", mensajes: [msg(T - 4 * DIA)] });
    const reciente = lead({ nombre: "Reciente", mensajes: [msg(T - 1 * DIA)] });
    const conTarea = lead({ nombre: "ConTarea", mensajes: [msg(T - 4 * DIA)], tareas: [{ id: "t", texto: "Llamar", hecha: false, ts: 0 }] });
    expect(motivos([frio, reciente, conTarea])).toEqual(["Frío:sinProximaAccion"]);
  });
  it("las ventas cerradas y la publicidad no aparecen", () => {
    const vendido = lead({ cierre: "si", mensajes: [msg(T - 9 * DIA)] });
    const spam = lead({ estado: "spam", mensajes: [msg(T - 9 * DIA)] });
    expect(motivos([vendido, spam])).toEqual([]);
  });
  it("preguntó por un modelo ya vendido sin otro igual en stock: se avisa; si queda otro disponible, no", () => {
    const cliente = lead({ nombre: "Ana", datos: { auto: "Toyota Hilux SRV" }, mensajes: [msg(T - 1 * DIA)] });
    expect(motivos([cliente], [{ marca: "Toyota", modelo: "Hilux", estado: "vendido" }])).toEqual(["Ana:autoVendido"]);
    expect(motivos([cliente], [{ marca: "Toyota", modelo: "Hilux", estado: "vendido" }, { marca: "Toyota", modelo: "Hilux", estado: "disponible" }])).toEqual([]);
  });
  it("una pérdida por precio entre 14 y 90 días es recuperable; por otro motivo, o muy reciente, o muy vieja, no", () => {
    const base = { cierre: "no" as const };
    const si = lead({ nombre: "Si", ...base, motivoCierre: "Precio", cierreEn: T - 20 * DIA });
    const pensado = lead({ nombre: "Pensado", ...base, motivoCierre: "Se lo ha pensado", cierreEn: T - 30 * DIA });
    const otro = lead({ nombre: "Otro", ...base, motivoCierre: "Ha elegido a otro", cierreEn: T - 20 * DIA });
    const reciente = lead({ nombre: "Reciente", ...base, motivoCierre: "Precio", cierreEn: T - 5 * DIA });
    const viejo = lead({ nombre: "Viejo", ...base, motivoCierre: "Precio", cierreEn: T - 200 * DIA });
    expect(motivos([si, pensado, otro, reciente, viejo]).sort()).toEqual(["Pensado:recuperable", "Si:recuperable"]);
  });
  it("orden: auto vendido, luego sin próxima acción (más días primero), luego recuperables", () => {
    const a = lead({ nombre: "A", mensajes: [msg(T - 3 * DIA)] });
    const b = lead({ nombre: "B", mensajes: [msg(T - 8 * DIA)] });
    const c = lead({ nombre: "C", cierre: "no", motivoCierre: "Precio", cierreEn: T - 20 * DIA });
    const d = lead({ nombre: "D", datos: { auto: "Hilux" }, mensajes: [msg(T - 1 * DIA)] });
    expect(motivos([a, b, c, d], [{ marca: "Toyota", modelo: "Hilux", estado: "vendido" }])).toEqual(["D:autoVendido", "B:sinProximaAccion", "A:sinProximaAccion", "C:recuperable"]);
  });
});
