import { describe, expect, it } from "vitest";
import { normalizarPatente, patenteValida, proveedorActual } from "./informes";

describe("informes", () => {
  it("normaliza y valida patentes viejas y Mercosur", () => {
    expect(normalizarPatente(" ab-123 cd ")).toBe("AB123CD");
    expect(patenteValida("ABC123")).toBe(true);
    expect(patenteValida("AB123CD")).toBe(true);
    expect(patenteValida("1234567")).toBe(false);
  });

  it("el proveedor actual es el demo, se declara demo y da siempre lo mismo para la misma patente", async () => {
    const p = proveedorActual();
    expect(p.demo).toBe(true);
    expect(await p.multas("AB123CD")).toEqual(await p.multas("AB123CD"));
    expect((await p.dominio("AB123CD")).titular).toBe("TITULAR DE EJEMPLO");
  });
});
