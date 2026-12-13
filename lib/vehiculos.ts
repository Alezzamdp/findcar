// Stock de vehículos y la ficha histórica de cada uno (el «Carfax» de la agencia). Son tipos y reglas
// puras: la base de datos está en bd.ts y la pantalla en cliente/vista-stock.tsx.

export type EstadoVehiculo = "disponible" | "reservado" | "vendido";

export const ESTADOS_VEHICULO: { id: EstadoVehiculo; nombre: string }[] = [
  { id: "disponible", nombre: "Disponible" },
  { id: "reservado", nombre: "Reservado" },
  { id: "vendido", nombre: "Vendido" },
];

export type TipoEvento =
  | "ingreso"
  | "titular"
  | "choque"
  | "service"
  | "reparacion"
  | "vtv"
  | "multa"
  | "peritaje"
  | "documentacion"
  | "venta"
  | "otro";

export const TIPOS_EVENTO: { id: TipoEvento; nombre: string }[] = [
  { id: "ingreso", nombre: "Ingreso" },
  { id: "titular", nombre: "Titular" },
  { id: "choque", nombre: "Choque" },
  { id: "service", nombre: "Service" },
  { id: "reparacion", nombre: "Reparación" },
  { id: "vtv", nombre: "VTV" },
  { id: "multa", nombre: "Multa" },
  { id: "peritaje", nombre: "Peritaje" },
  { id: "documentacion", nombre: "Documentación" },
  { id: "venta", nombre: "Venta" },
  { id: "otro", nombre: "Otro" },
];

export type GravedadEvento = "leve" | "media" | "grave";

export interface Vehiculo {
  id: string;
  /** El ID corto de la ficha (V-1A2B3C4D): el mismo que se escribe en la carpeta del auto. */
  codigo: string;
  marca: string;
  modelo: string;
  version: string | null;
  anio: number | null;
  km: number | null;
  color: string | null;
  patente: string | null;
  chasis: string | null;
  motor: string | null;
  precio: number | null;
  /** Lo que costó comprarlo, en la misma moneda que el precio. Es del dueño: no sale al catálogo ni al asistente. */
  costo: number | null;
  /** Suma de los gastos de reacondicionamiento y otros. Null = oculto o sin cargar (mirá `gastosVisibles` de la respuesta). */
  gastos?: number | null;
  /** Lo que realmente se cobró al venderlo. Privado como el costo: null si no hay permiso o no se cargó. */
  precioVentaReal?: number | null;
  moneda: "ARS" | "USD";
  estado: EstadoVehiculo;
  ingreso: number;
  notas: string | null;
  /** Ids de sus fotos, en orden; la primera es la portada. Se ven en /api/vehiculos/foto/<id>. */
  fotos: string[];
}

export interface EventoVehiculo {
  id: string;
  vehiculoId: string;
  tipo: TipoEvento;
  /** AAAA-MM-DD */
  fecha: string;
  km: number | null;
  titulo: string;
  detalle: string | null;
  gravedad: GravedadEvento | null;
  monto: number | null;
  ts: number;
}

export interface DatosVehiculoNuevo {
  marca: string;
  modelo: string;
  version?: string;
  anio?: number;
  km?: number;
  color?: string;
  patente?: string;
  chasis?: string;
  motor?: string;
  precio?: number;
  moneda?: "ARS" | "USD";
  notas?: string;
}

export const nombreVehiculo = (v: Pick<Vehiculo, "marca" | "modelo" | "version" | "anio">): string =>
  [v.marca, v.modelo, v.version, v.anio].filter(Boolean).join(" ");

export function precioVehiculo(v: Pick<Vehiculo, "precio" | "moneda">): string {
  if (v.precio === null) return "Sin precio";
  const numero = new Intl.NumberFormat("es-AR").format(v.precio);
  return v.moneda === "USD" ? `USD ${numero}` : `$ ${numero}`;
}

export function diasEnStock(ingreso: number, ahora: number): number {
  return Math.max(0, Math.floor((ahora - ingreso) / 86_400_000));
}

export interface ResumenFicha {
  titulares: number;
  choques: number;
  services: number;
  registros: number;
  /** Una fecha posterior con menos kilómetros que una anterior: señal de odómetro adulterado. */
  kmInconsistente: boolean;
}

export function resumirFicha(eventos: EventoVehiculo[]): ResumenFicha {
  const cuenta = (tipo: TipoEvento) => eventos.filter((e) => e.tipo === tipo).length;
  const conKm = eventos.filter((e) => e.km !== null).sort((a, b) => a.fecha.localeCompare(b.fecha));
  let kmInconsistente = false;
  for (let i = 1; i < conKm.length; i += 1) {
    if ((conKm[i].km as number) < (conKm[i - 1].km as number)) kmInconsistente = true;
  }
  return {
    titulares: cuenta("titular"),
    choques: cuenta("choque"),
    services: cuenta("service"),
    registros: eventos.length,
    kmInconsistente,
  };
}

export const esEstadoVehiculo = (v: unknown): v is EstadoVehiculo => v === "disponible" || v === "reservado" || v === "vendido";
export const esTipoEvento = (v: unknown): v is TipoEvento => TIPOS_EVENTO.some((t) => t.id === v);
export const esGravedad = (v: unknown): v is GravedadEvento => v === "leve" || v === "media" || v === "grave";

/** Lo que el asistente puede decir de un auto: nada de patente, chasis ni historial. */
export interface AutoParaAsistente {
  ref: string;
  descripcion: string;
  anio: number | null;
  km: number | null;
  precio: string;
  /** El precio como número, para calcular la financiación. */
  precioNumero: number | null;
  moneda: "ARS" | "USD";
  estado: EstadoVehiculo;
}

export function autoParaAsistente(v: Vehiculo): AutoParaAsistente {
  return { ref: v.codigo, descripcion: nombreVehiculo(v), anio: v.anio ?? null, km: v.km ?? null, precio: precioVehiculo(v), precioNumero: v.precio, moneda: v.moneda, estado: v.estado };
}

/** Los registros de la ficha que NO son un gasto: llevar un importe los contaría como gasto (inflaría el costo del auto). */
export const esTipoSinImporte = (t: TipoEvento): boolean => t === "venta" || t === "ingreso" || t === "titular";
