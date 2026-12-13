// Las cifras que le importan al dueño de la agencia: cuánta plata hay parada en autos, hace cuánto,
// cuáles no se mueven y por cuáles preguntan. Todo sale del stock y de los clientes: nada aparte. Puro.
// Los pesos y los dólares no se suman entre sí (no hay cotización): los autos en dólares se cuentan aparte.

import { diasEnStock, nombreVehiculo, type EventoVehiculo, type Vehiculo } from "./vehiculos";

export interface TramoStock {
  nombre: string;
  autos: number;
  /** Precio de venta de esos autos, en pesos. */
  venta: number;
}

export interface AutoViejo {
  id: string;
  nombre: string;
  dias: number;
  precio: number | null;
  moneda: "ARS" | "USD";
  consultas: number;
}

export interface Estadisticas {
  disponibles: number;
  reservados: number;
  /** Lo que costó el stock en pesos (disponibles y reservados con costo cargado). */
  capitalCosto: number | null;
  /** Lo que valen a precio de lista esos mismos autos. */
  capitalVenta: number;
  /** Margen que queda si se venden todos a lista: venta − costo, solo de los que tienen costo. */
  margenPotencial: number | null;
  /** null = no autorizado a ver costos (distinto de 0: «ninguno sin costo»). */
  sinCosto: number | null;
  /** Si quien pide las cifras puede ver los costos. Sin permiso, las cifras de costo vienen en null. */
  costosVisibles: boolean;
  enDolares: { autos: number; venta: number };
  edadPromedio: number;
  tramos: TramoStock[];
  /** Plata parada en autos de más de 60 días, en pesos a precio de lista. */
  ventaParada60: number;
  viejos: AutoViejo[];
  /** `monto` = lo realmente cobrado (precio de venta real). Null sin permiso de costos. `sinPrecioReal`: ventas que no suman porque falta ese dato. */
  vendidos30: { autos: number; monto: number | null; sinPrecioReal: number };
  /** Los más consultados (clientes que mencionan ese auto), de mayor a menor. */
  masConsultados: { nombre: string; consultas: number }[];
  faltantes: { sinFoto: number; sinPrecio: number; sinPatente: number };
}

const TRAMOS: [string, number, number][] = [
  ["Hasta 30 días", 0, 30],
  ["31 a 60 días", 31, 60],
  ["61 a 90 días", 61, 90],
  ["Más de 90 días", 91, Infinity],
];

/** Cuántos clientes (sin contar publicidad) nombran este modelo en su «auto de interés». */
export function consultasDe(v: Pick<Vehiculo, "marca" | "modelo">, leads: { estado: string; datos: Record<string, string> }[]): number {
  const modelo = v.modelo.trim().toLowerCase();
  if (!modelo) return 0;
  return leads.filter((l) => l.estado !== "spam" && (l.datos.auto ?? "").toLowerCase().includes(modelo)).length;
}

export function calcularEstadisticas(
  vehiculos: Vehiculo[],
  eventos: EventoVehiculo[],
  leads: { estado: string; datos: Record<string, string> }[],
  ahora: number,
  costosVisibles = true,
): Estadisticas {
  const enStock = vehiculos.filter((v) => v.estado !== "vendido");
  const ars = enStock.filter((v) => v.moneda === "ARS");
  const conCosto = ars.filter((v) => costosVisibles && v.costo !== null && v.precio !== null);
  const dolares = enStock.filter((v) => v.moneda === "USD");
  const dias = (v: Vehiculo) => diasEnStock(v.ingreso, ahora);

  const tramos: TramoStock[] = TRAMOS.map(([nombre, desde, hasta]) => {
    const dentro = ars.filter((v) => dias(v) >= desde && dias(v) <= hasta);
    return { nombre, autos: dentro.length, venta: dentro.reduce((t, v) => t + (v.precio ?? 0), 0) };
  });

  const desde = ahora - 30 * 86_400_000;
  const ventas = eventos.filter((e) => e.tipo === "venta" && Date.parse(`${e.fecha}T12:00:00`) >= desde);
  const vendidos = new Map(vehiculos.map((v) => [v.id, v]));
  // Solo cuenta lo realmente cobrado: el precio de lista actual no es lo que se vendió. Sin permiso de costos no se muestra el monto.
  const montoVendido = costosVisibles ? ventas.reduce((t, e) => t + (vendidos.get(e.vehiculoId)?.moneda === "ARS" ? (vendidos.get(e.vehiculoId)?.precioVentaReal ?? 0) : 0), 0) : null;
  const sinPrecioReal = costosVisibles ? ventas.filter((e) => vendidos.get(e.vehiculoId)?.precioVentaReal == null).length : 0;

  const consultas = (v: Vehiculo) => consultasDe(v, leads);
  const disponibles = enStock.filter((v) => v.estado === "disponible");

  return {
    disponibles: disponibles.length,
    reservados: enStock.length - disponibles.length,
    capitalCosto: costosVisibles ? conCosto.reduce((t, v) => t + (v.costo ?? 0), 0) : null,
    // Con permiso de costos: el valor de lista de los autos con costo (para comparar con el capital). Sin él: todos los autos en pesos.
    capitalVenta: (costosVisibles ? conCosto : ars).reduce((t, v) => t + (v.precio ?? 0), 0),
    margenPotencial: costosVisibles ? conCosto.reduce((t, v) => t + ((v.precio ?? 0) - (v.costo ?? 0)), 0) : null,
    sinCosto: costosVisibles ? ars.length - conCosto.length : null,
    costosVisibles,
    enDolares: { autos: dolares.length, venta: dolares.reduce((t, v) => t + (v.precio ?? 0), 0) },
    edadPromedio: enStock.length ? Math.round(enStock.reduce((t, v) => t + dias(v), 0) / enStock.length) : 0,
    tramos,
    ventaParada60: ars.filter((v) => dias(v) > 60).reduce((t, v) => t + (v.precio ?? 0), 0),
    viejos: [...disponibles]
      .sort((a, b) => dias(b) - dias(a))
      .filter((v) => dias(v) >= 45)
      .slice(0, 3)
      .map((v) => ({ id: v.id, nombre: nombreVehiculo(v), dias: dias(v), precio: v.precio, moneda: v.moneda, consultas: consultas(v) })),
    vendidos30: { autos: ventas.length, monto: montoVendido, sinPrecioReal },
    masConsultados: disponibles
      .map((v) => ({ nombre: nombreVehiculo(v), consultas: consultas(v) }))
      .filter((x) => x.consultas > 0)
      .sort((a, b) => b.consultas - a.consultas)
      .slice(0, 3),
    faltantes: {
      sinFoto: disponibles.filter((v) => v.fotos.length === 0).length,
      sinPrecio: disponibles.filter((v) => v.precio === null).length,
      sinPatente: disponibles.filter((v) => !v.patente).length,
    },
  };
}
