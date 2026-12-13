// Rentabilidad por unidad, reglas puras. Separa tres cosas que no se mezclan:
//  · costo total (lo que hay metido en el auto: compra + gastos),
//  · margen POTENCIAL (precio de lista − costo total: todavía no existe, es una expectativa),
//  · ganancia REALIZADA (solo con la venta cerrada: precio final − costo total − comisiones − parte de terceros).
// Los pesos y los dólares no se suman: cada cálculo se hace en la moneda del auto. Sin costos autorizados
// (rol sin `ver_costos`) todo lo que dependa del costo es null, nunca 0.

export type Propiedad = "propio" | "consignacion" | "inversor" | "permuta";

export interface UnidadFinanciera {
  propiedad: Propiedad;
  moneda: "ARS" | "USD";
  /** Lo que costó (propio/permuta/inversor) o lo acordado con el dueño (consignación: lo que se le liquida). */
  costo: number | null;
  gastos: number | null;
  precioLista: number | null;
  /** Solo si está vendido. */
  precioFinal?: number | null;
  comisionVendedor?: number | null;
  /** Inversor: % de la ganancia que se queda el inversor (0–100). */
  participacionInversorPct?: number | null;
  /** Consignación: comisión de la agencia en %, sobre el precio final (0–100). */
  comisionConsignacionPct?: number | null;
  ingreso: number;
  /** Fecha de la venta (ms), solo vendidos. */
  vendidoEn?: number | null;
}

const DIA = 86_400_000;
const num = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const pct = (n: number | null | undefined) => Math.min(100, Math.max(0, num(n)));

/** Costo total metido en la unidad. Null si no hay costo cargado o no se puede ver. */
export function costoTotal(u: UnidadFinanciera, costosVisibles = true): number | null {
  if (!costosVisibles || u.costo === null) return null;
  return u.costo + num(u.gastos);
}

/** Lo que la agencia tiene realmente inmovilizado: en consignación la plata es del dueño, solo cuentan los gastos propios. */
export function capitalInmovilizado(u: UnidadFinanciera, costosVisibles = true): number | null {
  if (!costosVisibles) return null;
  if (u.propiedad === "consignacion") return num(u.gastos);
  if (u.costo === null) return null;
  return u.costo + num(u.gastos);
}

/** Expectativa, no ganancia. Null si falta precio o costo, o si ya está vendido (ahí manda la realizada). */
export function margenPotencial(u: UnidadFinanciera, costosVisibles = true): number | null {
  if (u.precioFinal != null) return null;
  const ct = costoTotal(u, costosVisibles);
  if (ct === null || u.precioLista === null) return null;
  if (u.propiedad === "consignacion") return Math.round((u.precioLista * pct(u.comisionConsignacionPct)) / 100) - num(u.gastos);
  return u.precioLista - ct;
}

export interface GananciaRealizada {
  /** Ganancia total de la operación, antes de repartir con un inversor. */
  bruta: number;
  /** Lo que le queda a la agencia. */
  agencia: number;
  /** Lo que se lleva el inversor (solo propiedad "inversor"). */
  inversor: number;
  /** Lo que se le liquida al dueño (solo consignación). */
  dueno: number;
  comisiones: number;
}

/** Solo existe con la venta cerrada. Antes de eso: null. */
export function gananciaRealizada(u: UnidadFinanciera, costosVisibles = true): GananciaRealizada | null {
  if (u.precioFinal == null) return null;
  if (!costosVisibles) return null;
  const comision = num(u.comisionVendedor);
  if (u.propiedad === "consignacion") {
    const comisionAgencia = Math.round((u.precioFinal * pct(u.comisionConsignacionPct)) / 100);
    const dueno = u.precioFinal - comisionAgencia;
    const agencia = comisionAgencia - num(u.gastos) - comision;
    return { bruta: agencia, agencia, inversor: 0, dueno, comisiones: comision };
  }
  if (u.costo === null) return null;
  const bruta = u.precioFinal - u.costo - num(u.gastos) - comision;
  if (u.propiedad === "inversor") {
    // El inversor solo participa de las ganancias; las pérdidas las absorbe la agencia (regla por defecto, a confirmar con la agencia).
    const inversor = bruta > 0 ? Math.round((bruta * pct(u.participacionInversorPct)) / 100) : 0;
    return { bruta, agencia: bruta - inversor, inversor, dueno: 0, comisiones: comision };
  }
  return { bruta, agencia: bruta, inversor: 0, dueno: 0, comisiones: comision };
}

export function diasHastaVenta(u: UnidadFinanciera): number | null {
  if (u.vendidoEn == null) return null;
  return Math.max(0, Math.round((u.vendidoEn - u.ingreso) / DIA));
}

/** Rentabilidad sobre el capital que puso la agencia, en %, un decimal. Null si no hay venta o capital. */
export function rentabilidadPct(u: UnidadFinanciera, costosVisibles = true): number | null {
  const g = gananciaRealizada(u, costosVisibles);
  const capital = capitalInmovilizado(u, costosVisibles);
  if (!g || !capital || capital <= 0) return null;
  return Math.round((g.agencia / capital) * 1000) / 10;
}

export interface ResumenCartera {
  moneda: "ARS" | "USD";
  capitalInmovilizado: number | null;
  margenPotencial: number | null;
  gananciaRealizada: number | null;
  unidadesVendidas: number;
  unidadesEnStock: number;
}

/** Agrega una cartera en UNA moneda. Potencial y realizada van en campos distintos y nunca se suman. */
export function resumirCartera(unidades: UnidadFinanciera[], moneda: "ARS" | "USD", costosVisibles = true): ResumenCartera {
  const de = unidades.filter((u) => u.moneda === moneda);
  const vendidas = de.filter((u) => u.precioFinal != null);
  const enStock = de.filter((u) => u.precioFinal == null);
  const suma = (xs: (number | null)[]) => (costosVisibles ? xs.reduce<number>((t, x) => t + (x ?? 0), 0) : null);
  return {
    moneda,
    capitalInmovilizado: suma(enStock.map((u) => capitalInmovilizado(u, costosVisibles))),
    margenPotencial: suma(enStock.map((u) => margenPotencial(u, costosVisibles))),
    gananciaRealizada: suma(vendidas.map((u) => gananciaRealizada(u, costosVisibles)?.agencia ?? null)),
    unidadesVendidas: vendidas.length,
    unidadesEnStock: enStock.length,
  };
}

export interface ResumenVendedor {
  vendedorId: string | null;
  moneda: "ARS" | "USD";
  ventas: number;
  /** Ganancia realizada que le queda a la agencia por sus ventas (sin repartir con inversores o dueños). */
  gananciaAgencia: number;
  /** Lo vendido (precio real) y lo cobrado en comisiones por esas ventas. */
  totalVendido: number;
  comisiones: number;
}

/** Ventas con precio real, agrupadas por vendedor y moneda. Sin vendedor cargado van en `vendedorId: null`. Null sin permiso de costos. */
export function resumirPorVendedor(items: { vendedorId: string | null; unidad: UnidadFinanciera }[], costosVisibles = true): ResumenVendedor[] | null {
  if (!costosVisibles) return null;
  const mapa = new Map<string, ResumenVendedor>();
  for (const { vendedorId, unidad } of items) {
    const g = gananciaRealizada(unidad);
    if (!g || unidad.precioFinal == null) continue;
    const clave = `${vendedorId ?? ""}|${unidad.moneda}`;
    const r = mapa.get(clave) ?? { vendedorId, moneda: unidad.moneda, ventas: 0, gananciaAgencia: 0, totalVendido: 0, comisiones: 0 };
    r.ventas += 1;
    r.gananciaAgencia += g.agencia;
    r.totalVendido += unidad.precioFinal;
    r.comisiones += g.comisiones;
    mapa.set(clave, r);
  }
  return [...mapa.values()].sort((a, b) => b.gananciaAgencia - a.gananciaAgencia);
}
