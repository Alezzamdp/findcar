import { describe, expect, it } from "vitest";
import { REGLAS_POR_DEFECTO } from "../agenda";
import { CUERPO_GENERAL } from "../configuracion";
import { crearSemilla } from "../semilla";
import type { OpcionesSemilla } from "./tipos";
import { CAMPOS_REFORMAS, VOCABULARIO_REFORMAS } from "../vocabulario";

const opciones: Partial<OpcionesSemilla> = {
  sector: "personalizado",
  base: "generico",
  plantilla: CUERPO_GENERAL,
  reglas: { ...REGLAS_POR_DEFECTO, zona: "America/Argentina/Buenos_Aires" },
  vocabulario: {
    ...VOCABULARIO_REFORMAS,
    cita: { singular: "visita", plural: "visitas", genero: "f" },
    catalogo: { singular: "auto", plural: "autos", genero: "m" },
  },
  campos: CAMPOS_REFORMAS,
  moneda: "ARS",
};

describe("ejemplos de una agencia de autos", () => {
  const ahora = new Date("2026-12-11T15:00:00Z");
  const s = crearSemilla("Mi agencia de autos", ahora, opciones);
  const textos = Object.values(s.leads).flatMap((l) => l.mensajes.map((m) => m.texto));

  it("genera los 20 clientes y hablan de autos, no de presupuestos", () => {
    expect(Object.keys(s.leads)).toHaveLength(20);
    const todo = textos.join("\n");
    expect(todo).toMatch(/Hilux|Amarok|Ranger|208|Cronos/);
    expect(todo).not.toMatch(/presupuesto/i);
  });

  it("las cuotas salen de la tabla de financiación y se dicen como estimación", () => {
    const con = textos.filter((t) => /cuotas fijas de unos/.test(t));
    expect(con.length).toBeGreaterThan(0);
    for (const t of con) expect(t).toContain("sujeto a aprobación");
  });

  it("sin la marca de autos, «Otro» sigue con sus ejemplos genéricos", () => {
    const g = crearSemilla("Otro", ahora, { ...opciones, vocabulario: VOCABULARIO_REFORMAS });
    expect(Object.values(g.leads).flatMap((l) => l.mensajes.map((m) => m.texto)).join("\n")).not.toMatch(/Hilux/);
  });
});
