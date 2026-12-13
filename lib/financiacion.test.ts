import { describe, expect, it } from "vitest";
import { condicionesPorAnio, mensajeFinanciacion, montoMaximo, planFinanciacion, resumenCondiciones, simular, telefonoWhatsapp } from "./financiacion";

describe("financiación CreditCar", () => {
  it("la tabla del flyer, por año", () => {
    expect(condicionesPorAnio(2026)).toEqual({ tasaAnual: 43, maximoFinanciar: 60, plazoMin: 6, plazoMax: 36, retorno: 2 });
    expect(condicionesPorAnio(2021)).toMatchObject({ tasaAnual: 43, maximoFinanciar: 60, retorno: 2 });
    expect(condicionesPorAnio(2020)).toEqual({ tasaAnual: 53, maximoFinanciar: 55, plazoMin: 6, plazoMax: 36, retorno: 3 });
    expect(condicionesPorAnio(2017)).toMatchObject({ maximoFinanciar: 55, plazoMax: 36 });
    expect(condicionesPorAnio(2016)).toMatchObject({ maximoFinanciar: 40, plazoMax: 30, retorno: 3 });
    expect(condicionesPorAnio(2014)).toMatchObject({ maximoFinanciar: 40, plazoMax: 30 });
    expect(condicionesPorAnio(2013)).toMatchObject({ maximoFinanciar: 35, plazoMax: 24 });
    expect(condicionesPorAnio(2011)).toMatchObject({ maximoFinanciar: 35, plazoMax: 24, tasaAnual: 53 });
  });

  it("fuera de 2011–2026 o sin año no se financia", () => {
    for (const a of [2010, 2027, null, undefined, 2019.5]) expect(condicionesPorAnio(a)).toBeNull();
    expect(simular(2005, 1_000_000, 12)).toBeNull();
  });

  it("cuota fija por sistema francés, con TNA / 12", () => {
    const s = simular(2021, 10_000_000, 12)!;
    // i = 43 % / 12; cuota = P·i / (1 − (1+i)^−n)
    expect(s.cuota).toBe(Math.round((10_000_000 * (0.43 / 12)) / (1 - Math.pow(1 + 0.43 / 12, -12))));
    expect(s.total).toBe(s.cuota * 12);
    expect(s.total).toBeGreaterThan(10_000_000);
  });

  it("rechaza plazos fuera de rango y montos inválidos", () => {
    expect(simular(2021, 1_000_000, 5)).toBeNull();
    expect(simular(2021, 1_000_000, 37)).toBeNull();
    expect(simular(2013, 1_000_000, 30)).toBeNull();
    expect(simular(2021, 0, 12)).toBeNull();
    expect(simular(2021, 1_000_000, 12.5)).toBeNull();
  });

  it("el retorno de la agencia: 2 % (2021–2026) o 3 % (2011–2020), solo con 12 cuotas o más", () => {
    expect(simular(2022, 10_000_000, 12)!.retornoAgencia).toBe(200_000);
    expect(simular(2019, 10_000_000, 24)!.retornoAgencia).toBe(300_000);
    expect(simular(2022, 10_000_000, 11)!.retornoAgencia).toBe(0);
  });

  it("monto máximo y resumen para el cliente (sin retorno)", () => {
    expect(montoMaximo(2021, 38_000_000)).toBe(22_800_000);
    expect(montoMaximo(2019, 30_000_000)).toBe(16_500_000);
    expect(montoMaximo(2030, 30_000_000)).toBeNull();
    const r = resumenCondiciones(2019)!;
    expect(r).toContain("55 %");
    expect(r).toContain("36 cuotas");
    expect(r).not.toMatch(/retorno/i);
  });
});

describe("plan por auto y mensaje al cliente", () => {
  it("la cuenta hecha: anticipo + cuotas, con el máximo financiable", () => {
    const p = planFinanciacion(2021, 38_000_000)!;
    expect(p.monto).toBe(22_800_000);
    expect(p.anticipo).toBe(15_200_000);
    expect(p.cuotas).toBe(24);
    expect(p.porcentaje).toBe(60);
    expect(planFinanciacion(2013, 10_000_000)!.cuotas).toBe(24);
    expect(planFinanciacion(2013, 10_000_000, 36)).toBeNull();
    expect(planFinanciacion(2030, 10_000_000)).toBeNull();
    expect(planFinanciacion(2021, null)).toBeNull();
  });

  it("nunca financia más del máximo aunque se pida", () => {
    expect(planFinanciacion(2021, 10_000_000, 12, 9_000_000)!.monto).toBe(6_000_000);
  });

  it("teléfono de WhatsApp de Argentina", () => {
    expect(telefonoWhatsapp("223 555-1234")).toBe("5492235551234");
    expect(telefonoWhatsapp("+54 9 223 555 1234")).toBe("5492235551234");
    expect(telefonoWhatsapp("0223 15 5551234")).toBe("5492235551234");
    expect(telefonoWhatsapp("123")).toBeNull();
  });

  it("el mensaje trae el plan y otras opciones, y nunca el retorno", () => {
    const t = mensajeFinanciacion({ nombre: "Toyota Hilux SRV 4x4 2019", anio: 2019, km: "90.000 km", precio: 30_000_000 }, 16_500_000, 24, "Ana")!;
    expect(t).toContain("Hola Ana!");
    expect(t).toContain("Anticipo: $ 13.500.000");
    expect(t).toContain("24 cuotas fijas de");
    expect(t).toContain("• 12 cuotas de");
    expect(t).toContain("sujetas a aprobación");
    expect(t).not.toMatch(/retorno|comisi/i);
    expect(mensajeFinanciacion({ nombre: "x", anio: 2005, precio: 1 }, 1, 12)).toBeNull();
  });
});
