import { describe, expect, it } from "vitest";
import { TIPOS_EVENTO, esTipoSinImporte } from "./vehiculos";

describe("registros de la ficha que no llevan importe de gasto", () => {
  it("venta, ingreso y titular no son gasto; los de taller y papeles sí pueden llevar importe", () => {
    expect(["venta", "ingreso", "titular"].every((t) => esTipoSinImporte(t as never))).toBe(true);
    for (const t of ["service", "reparacion", "peritaje", "documentacion", "vtv", "multa", "choque", "otro"] as const) expect(esTipoSinImporte(t)).toBe(false);
  });
  it("cubre todos los tipos conocidos (si se agrega uno nuevo, esta lista obliga a decidirlo)", () => {
    expect(TIPOS_EVENTO.map((t) => t.id).sort()).toEqual(["choque", "documentacion", "ingreso", "multa", "otro", "peritaje", "reparacion", "service", "titular", "venta", "vtv"]);
  });
});
