// Financiación de CreditCar, según su flyer «Más financiación, más ventas» (cuotas fijas en pesos).
// Todo sale de la tabla de abajo: si CreditCar cambia las condiciones, se cambia solo aquí.
//
// Supuestos que el flyer no aclara (por eso la cuota es «estimada» y siempre sujeta a aprobación):
// - la tasa anual es nominal y la mensual es TNA / 12, con cuota fija por sistema francés;
// - el retorno de la agencia es un porcentaje del monto financiado.
// El retorno es interno: no se muestra al cliente ni lo ve el asistente.

export interface CondicionesFinanciacion {
  /** Tasa anual en porcentaje (43 = 43 %). */
  tasaAnual: number;
  /** Máximo del valor del auto que se puede financiar, en porcentaje. */
  maximoFinanciar: number;
  plazoMin: number;
  plazoMax: number;
  /** Retorno para la agencia, en porcentaje del monto financiado. */
  retorno: number;
}

/** Plazo mínimo para cobrar el retorno. */
export const PLAZO_MINIMO_RETORNO = 12;

const ANIO_MIN = 2011;
const ANIO_MAX = 2026;

/** null = ese año no se financia (fuera de 2011–2026). */
export function condicionesPorAnio(anio: number | null | undefined): CondicionesFinanciacion | null {
  if (!Number.isInteger(anio) || (anio as number) < ANIO_MIN || (anio as number) > ANIO_MAX) return null;
  const a = anio as number;
  return {
    tasaAnual: a >= 2021 ? 43 : 53,
    maximoFinanciar: a >= 2021 ? 60 : a >= 2017 ? 55 : a >= 2014 ? 40 : 35,
    plazoMin: 6,
    plazoMax: a >= 2017 ? 36 : a >= 2014 ? 30 : 24,
    retorno: a >= 2021 ? 2 : 3,
  };
}

export interface Simulacion {
  monto: number;
  cuotas: number;
  cuota: number;
  total: number;
  tasaAnual: number;
  /** Retorno en pesos para la agencia; 0 si el plazo es menor a 12 meses. */
  retornoAgencia: number;
}

/** Cuota fija (sistema francés, tasa mensual = TNA / 12). null si los datos no valen. */
export function simular(anio: number | null | undefined, monto: number, cuotas: number): Simulacion | null {
  const c = condicionesPorAnio(anio);
  if (!c || !Number.isFinite(monto) || monto <= 0 || !Number.isInteger(cuotas) || cuotas < c.plazoMin || cuotas > c.plazoMax) return null;
  const i = c.tasaAnual / 100 / 12;
  const cuota = (monto * i) / (1 - Math.pow(1 + i, -cuotas));
  return {
    monto,
    cuotas,
    cuota: Math.round(cuota),
    total: Math.round(cuota) * cuotas,
    tasaAnual: c.tasaAnual,
    retornoAgencia: cuotas >= PLAZO_MINIMO_RETORNO ? Math.round((monto * c.retorno) / 100) : 0,
  };
}

/** El monto máximo a financiar de un auto de ese precio (redondeado hacia abajo). */
export function montoMaximo(anio: number | null | undefined, precio: number | null | undefined): number | null {
  const c = condicionesPorAnio(anio);
  if (!c || !precio || precio <= 0) return null;
  return Math.floor((precio * c.maximoFinanciar) / 100);
}

/** El texto corto para el cliente: sin el retorno de la agencia. */
export function resumenCondiciones(anio: number | null | undefined): string | null {
  const c = condicionesPorAnio(anio);
  return c ? `hasta ${c.maximoFinanciar} % del valor, de ${c.plazoMin} a ${c.plazoMax} cuotas fijas en pesos (tasa ${c.tasaAnual} % anual)` : null;
}

export interface PlanFinanciacion {
  precio: number;
  anticipo: number;
  monto: number;
  cuotas: number;
  cuota: number;
  total: number;
  /** El porcentaje del valor que se financia. */
  porcentaje: number;
}

/** Los plazos que se ofrecen: de los habituales, los que entran en las condiciones del año. */
export function plazosOfrecidos(anio: number | null | undefined): number[] {
  const c = condicionesPorAnio(anio);
  return c ? [6, 12, 18, 24, 30, 36].filter((n) => n >= c.plazoMin && n <= c.plazoMax) : [];
}

/**
 * La cuenta hecha de un auto en pesos: el máximo financiable (o el monto que se pida) en `cuotas`
 * cuotas (24 si no se dice, o el plazo máximo si es menor). null si no se financia o no tiene precio.
 */
export function planFinanciacion(anio: number | null | undefined, precio: number | null | undefined, cuotas?: number, monto?: number): PlanFinanciacion | null {
  const c = condicionesPorAnio(anio);
  const maximo = montoMaximo(anio, precio);
  if (!c || !maximo || !precio) return null;
  const m = Math.min(maximo, monto ?? maximo);
  const n = cuotas ?? Math.min(24, c.plazoMax);
  const s = simular(anio, m, n);
  if (!s) return null;
  return { precio, anticipo: precio - m, monto: m, cuotas: n, cuota: s.cuota, total: s.total, porcentaje: Math.round((m / precio) * 100) };
}

const PESOS = new Intl.NumberFormat("es-AR");
export const enPesos = (n: number) => `$ ${PESOS.format(n)}`;

/** Solo dígitos para el enlace de WhatsApp: «223 555 1234» → «5492235551234». null si no parece un teléfono. */
export function telefonoWhatsapp(entrada: string, prefijo = "54"): string | null {
  const d = entrada.replace(/\D/g, "");
  if (d.length < 8) return null;
  if (entrada.trim().startsWith("+") || d.startsWith(prefijo)) return d;
  const sin0 = d.replace(/^0/, "").replace(/^(\d{2,4})15(\d{6,8})$/, "$1$2");
  return `${prefijo}9${sin0}`;
}

/**
 * El mensaje de financiación para el cliente: el auto, el anticipo, la cuota elegida y las otras
 * opciones de plazo. Sin el retorno de la agencia ni datos internos del auto.
 */
export function mensajeFinanciacion(auto: { nombre: string; anio: number | null; km?: string; precio: number }, monto: number, cuotas: number, cliente?: string): string | null {
  const principal = simular(auto.anio, monto, cuotas);
  if (!principal) return null;
  const otras = plazosOfrecidos(auto.anio)
    .filter((n) => n !== cuotas)
    .map((n) => ({ n, s: simular(auto.anio, monto, n) }))
    .filter((x) => x.s)
    .map((x) => `• ${x.n} cuotas de ${enPesos(x.s!.cuota)}`);
  return [
    `Hola${cliente ? ` ${cliente}` : ""}! Te paso la financiación del ${auto.nombre}${auto.km ? ` (${auto.km})` : ""}:`,
    "",
    `Precio: ${enPesos(auto.precio)}`,
    `Anticipo: ${enPesos(auto.precio - monto)}`,
    `Financiado: ${enPesos(monto)}`,
    `👉 ${cuotas} cuotas fijas de ${enPesos(principal.cuota)}`,
    ...(otras.length ? ["", "Otras opciones:", ...otras] : []),
    "",
    "Cuotas fijas en pesos, estimadas y sujetas a aprobación. Cualquier duda, avisame.",
  ].join("\n");
}
