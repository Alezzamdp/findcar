import { describe, expect, it } from "vitest";
import { capitalInmovilizado, costoTotal, diasHastaVenta, gananciaRealizada, margenPotencial, rentabilidadPct, resumirCartera, type UnidadFinanciera } from "./rentabilidad";

const base: UnidadFinanciera = { propiedad: "propio", moneda: "ARS", costo: 10_000_000, gastos: 500_000, precioLista: 13_000_000, ingreso: Date.UTC(2026, 0, 1) };

describe("rentabilidad por unidad", () => {
  it("costo total = compra + gastos; sin permiso de costos es null, no 0", () => {
    expect(costoTotal(base)).toBe(10_500_000);
    expect(costoTotal(base, false)).toBeNull();
    expect(costoTotal({ ...base, costo: null })).toBeNull();
  });
  it("margen potencial es lista − costo total y no es ganancia realizada", () => {
    expect(margenPotencial(base)).toBe(2_500_000);
    expect(gananciaRealizada(base)).toBeNull();
  });
  it("vendido: la ganancia sale del precio FINAL, no del de lista, y resta comisión", () => {
    const v = { ...base, precioFinal: 12_400_000, comisionVendedor: 200_000, vendidoEn: Date.UTC(2026, 1, 1) };
    expect(margenPotencial(v)).toBeNull();
    expect(gananciaRealizada(v)?.bruta).toBe(1_700_000);
    expect(diasHastaVenta(v)).toBe(31);
    expect(rentabilidadPct(v)).toBe(16.2);
  });
  it("vendido por menos que el costo: pérdida negativa, no 0", () => {
    expect(gananciaRealizada({ ...base, precioFinal: 9_000_000 })?.bruta).toBe(-1_500_000);
  });
  it("inversor: se reparte solo la ganancia; la pérdida la absorbe la agencia", () => {
    const i = { ...base, propiedad: "inversor" as const, participacionInversorPct: 40, precioFinal: 12_500_000 };
    expect(gananciaRealizada(i)).toMatchObject({ bruta: 2_000_000, inversor: 800_000, agencia: 1_200_000 });
    expect(gananciaRealizada({ ...i, precioFinal: 9_000_000 })).toMatchObject({ inversor: 0, agencia: -1_500_000 });
  });
  it("consignación: el capital inmovilizado son solo los gastos y al dueño se le liquida el resto", () => {
    const c = { ...base, propiedad: "consignacion" as const, costo: 0, gastos: 100_000, comisionConsignacionPct: 5, precioFinal: 12_000_000 };
    expect(capitalInmovilizado(c)).toBe(100_000);
    expect(gananciaRealizada(c)).toMatchObject({ dueno: 11_400_000, agencia: 500_000 });
  });
  it("los porcentajes fuera de rango se acotan", () => {
    expect(gananciaRealizada({ ...base, propiedad: "inversor", participacionInversorPct: 250, precioFinal: 12_500_000 })?.inversor).toBe(2_000_000);
  });
  it("la cartera no mezcla monedas ni potencial con realizada", () => {
    const r = resumirCartera([base, { ...base, precioFinal: 12_000_000 }, { ...base, moneda: "USD", costo: 5000, gastos: 0, precioLista: 6000 }], "ARS");
    expect(r).toMatchObject({ capitalInmovilizado: 10_500_000, margenPotencial: 2_500_000, gananciaRealizada: 1_500_000, unidadesVendidas: 1, unidadesEnStock: 1 });
  });
  it("sin permiso de costos, la cartera no filtra nada financiero", () => {
    const r = resumirCartera([base, { ...base, precioFinal: 12_000_000 }], "ARS", false);
    expect(r.capitalInmovilizado).toBeNull();
    expect(r.margenPotencial).toBeNull();
    expect(r.gananciaRealizada).toBeNull();
  });
});

import { resumirPorVendedor } from "./rentabilidad";
describe("rentabilidad por vendedor", () => {
  const venta = (precioFinal: number, extra: Partial<UnidadFinanciera> = {}): UnidadFinanciera => ({ ...base, precioFinal, ...extra });
  it("agrupa por vendedor y moneda, ordena por ganancia y deja aparte lo que no tiene vendedor", () => {
    const r = resumirPorVendedor([
      { vendedorId: "a", unidad: venta(12_000_000) },
      { vendedorId: "a", unidad: venta(11_000_000, { comisionVendedor: 100_000 }) },
      { vendedorId: "b", unidad: venta(13_500_000) },
      { vendedorId: null, unidad: venta(10_800_000) },
      { vendedorId: "a", unidad: { ...base, moneda: "USD", costo: 5000, gastos: 0, precioFinal: 6500 } },
    ])!;
    expect(r.map((x) => [x.vendedorId, x.moneda, x.ventas, x.gananciaAgencia])).toEqual([
      ["b", "ARS", 1, 3_000_000],
      ["a", "ARS", 2, 1_500_000 + 400_000],
      [null, "ARS", 1, 300_000],
      ["a", "USD", 1, 1500],
    ]);
  });
  it("lo que no se vendió con precio real no cuenta, y sin permiso de costos no devuelve nada", () => {
    expect(resumirPorVendedor([{ vendedorId: "a", unidad: base }])).toEqual([]);
    expect(resumirPorVendedor([{ vendedorId: "a", unidad: venta(12_000_000) }], false)).toBeNull();
  });
});
