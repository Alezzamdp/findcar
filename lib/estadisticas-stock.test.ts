import { describe, expect, it } from "vitest";
import { calcularEstadisticas, consultasDe } from "./estadisticas-stock";
import type { EventoVehiculo, Vehiculo } from "./vehiculos";

const DIA = 86_400_000;
const AHORA = Date.parse("2026-12-11T12:00:00Z");

function auto(id: string, extra: Partial<Vehiculo> = {}): Vehiculo {
  return {
    id, codigo: `V-${id}`, marca: "Marca", modelo: `Modelo${id}`, version: null, anio: 2020, km: 1, color: null, patente: "AB123CD", chasis: null, motor: null,
    precio: 10_000_000, costo: 8_000_000, moneda: "ARS", estado: "disponible", ingreso: AHORA - 10 * DIA, notas: null, fotos: ["f"], ...extra,
  };
}

describe("estadísticas del dueño", () => {
  it("capital, margen y autos sin costo, sin mezclar pesos y dólares", () => {
    const e = calcularEstadisticas(
      [auto("1"), auto("2", { precio: 20_000_000, costo: 15_000_000 }), auto("3", { costo: null }), auto("4", { moneda: "USD", precio: 20_000 }), auto("5", { estado: "vendido" })],
      [], [], AHORA,
    );
    expect(e.capitalCosto).toBe(23_000_000);
    expect(e.capitalVenta).toBe(30_000_000);
    expect(e.margenPotencial).toBe(7_000_000);
    expect(e.sinCosto).toBe(1);
    expect(e.enDolares).toEqual({ autos: 1, venta: 20_000 });
    expect(e.disponibles).toBe(4);
  });

  it("antigüedad: tramos, promedio, parado y los más viejos", () => {
    const e = calcularEstadisticas(
      [auto("1", { ingreso: AHORA - 5 * DIA }), auto("2", { ingreso: AHORA - 50 * DIA }), auto("3", { ingreso: AHORA - 75 * DIA }), auto("4", { ingreso: AHORA - 120 * DIA })],
      [], [], AHORA,
    );
    expect(e.tramos.map((t) => t.autos)).toEqual([1, 1, 1, 1]);
    expect(e.edadPromedio).toBe(63); // (5 + 50 + 75 + 120) / 4 = 62,5
    expect(e.ventaParada60).toBe(20_000_000);
    expect(e.viejos.map((v) => v.dias)).toEqual([120, 75, 50]);
  });

  it("vendidos en los últimos 30 días: el monto es lo REALMENTE cobrado, no el precio de lista", () => {
    const venta = (vehiculoId: string, fecha: string): EventoVehiculo => ({ id: fecha + vehiculoId, vehiculoId, tipo: "venta", fecha, km: null, titulo: "Vendido", detalle: null, gravedad: null, monto: null, ts: 0 });
    const autos = [auto("1", { estado: "vendido", precioVentaReal: 9_400_000 }), auto("2", { estado: "vendido", precio: 5_000_000, precioVentaReal: 4_000_000 }), auto("3", { estado: "vendido" })];
    const e = calcularEstadisticas(autos, [venta("1", "2026-12-01"), venta("2", "2026-09-01"), venta("3", "2026-12-02")], [], AHORA);
    // El 1 se vendió en 9,4 M aunque el precio de lista es 10 M; el 2 es de hace meses; el 3 no tiene precio real: no suma y se avisa.
    expect(e.vendidos30).toEqual({ autos: 2, monto: 9_400_000, sinPrecioReal: 1 });
  });

  it("sin permiso de costos no se muestra ningún monto vendido", () => {
    const venta: EventoVehiculo = { id: "v", vehiculoId: "1", tipo: "venta", fecha: "2026-12-01", km: null, titulo: "Vendido", detalle: null, gravedad: null, monto: null, ts: 0 };
    const e = calcularEstadisticas([auto("1", { estado: "vendido", precioVentaReal: 9_400_000 })], [venta], [], AHORA, false);
    expect(e.vendidos30).toEqual({ autos: 1, monto: null, sinPrecioReal: 0 });
  });

  it("consultas por modelo, sin contar publicidad, y lo que falta cargar", () => {
    const leads = [
      { estado: "conversacion", datos: { auto: "Toyota Hilux SRV" } },
      { estado: "visita", datos: { auto: "toyota hilux" } },
      { estado: "spam", datos: { auto: "Hilux" } },
    ];
    expect(consultasDe({ marca: "Toyota", modelo: "Hilux" }, leads)).toBe(2);
    const e = calcularEstadisticas([auto("1", { modelo: "Hilux", fotos: [] , patente: null}), auto("2", { precio: null })], [], leads, AHORA);
    expect(e.masConsultados).toEqual([{ nombre: "Marca Hilux 2020", consultas: 2 }]);
    expect(e.faltantes).toEqual({ sinFoto: 1, sinPrecio: 1, sinPatente: 1 });
  });
});
