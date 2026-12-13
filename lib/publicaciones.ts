// Publicaciones y campañas (FINDCAR Publish & Ads): reglas puras, sin red ni base de datos.
//
// Todo texto comercial sale SOLO de la ficha del vehículo y de lo que el usuario confirma: nunca se
// inventan kilometraje, estado mecánico, equipamiento, historial, documentación ni garantías.
// Los límites de gasto y la autorización se validan acá, en el servidor; la pantalla solo los muestra.

import { nombreVehiculo, type Vehiculo } from "./vehiculos";

export type Canal = "mercadolibre" | "meta";
export type ObjetivoCampania = "mostrar" | "consultas" | "whatsapp" | "trafico" | "unidad";

export const OBJETIVOS: { id: ObjetivoCampania; nombre: string }[] = [
  { id: "whatsapp", nombre: "Conversaciones por WhatsApp" },
  { id: "consultas", nombre: "Conseguir consultas" },
  { id: "unidad", nombre: "Promocionar esta unidad" },
  { id: "mostrar", nombre: "Mostrar el vehículo" },
  { id: "trafico", nombre: "Llevar tráfico a la publicación" },
];

export const esObjetivo = (v: unknown): v is ObjetivoCampania => OBJETIVOS.some((o) => o.id === v);

export interface TextosComerciales {
  /** Título de Mercado Libre (la plataforma limita el largo; ver LARGO_TITULO_ML). */
  titulo: string;
  descripcion: string;
  textoPrincipalMeta: string;
  titularMeta: string;
  llamadaAccion: string;
  destacados: string[];
  /** Variantes del texto principal para probar. */
  variantes: string[];
}

/** Límite de caracteres del título en Mercado Libre (confirmar en la documentación vigente antes de publicar de verdad). */
export const LARGO_TITULO_ML = 60;

function moneda(v: Pick<Vehiculo, "precio" | "moneda">): string | null {
  if (v.precio == null) return null;
  const n = new Intl.NumberFormat("es-AR").format(v.precio);
  return v.moneda === "USD" ? `USD ${n}` : `$ ${n}`;
}

function recortar(s: string, max: number): string {
  if (s.length <= max) return s;
  const corte = s.slice(0, max - 1);
  const ultimoEspacio = corte.lastIndexOf(" ");
  return (ultimoEspacio > max * 0.6 ? corte.slice(0, ultimoEspacio) : corte).trimEnd() + "…";
}

/** Datos que se usan, con su nombre: sirve para mostrarle al usuario de dónde sale cada texto. */
export function datosDeLaFicha(v: Vehiculo): { clave: string; valor: string }[] {
  const datos: { clave: string; valor: string }[] = [{ clave: "Vehículo", valor: nombreVehiculo(v) }];
  if (v.km != null) datos.push({ clave: "Kilometraje", valor: `${new Intl.NumberFormat("es-AR").format(v.km)} km` });
  if (v.color) datos.push({ clave: "Color", valor: v.color });
  const p = moneda(v);
  if (p) datos.push({ clave: "Precio", valor: p });
  return datos;
}

/** Faltantes que impiden publicar con calidad. Lista vacía = se puede preparar. */
export function faltantesParaPublicar(v: Vehiculo, cantidadFotos: number): string[] {
  const f: string[] = [];
  if (!v.marca || !v.modelo) f.push("marca y modelo");
  if (v.anio == null) f.push("año");
  if (v.km == null) f.push("kilometraje");
  if (v.precio == null) f.push("precio");
  if (cantidadFotos < 1) f.push("al menos una foto");
  if (v.estado !== "disponible") f.push("que el vehículo esté disponible");
  return f;
}

export function generarTextos(v: Vehiculo, opciones: { whatsapp?: string | null } = {}): TextosComerciales {
  const nombre = nombreVehiculo(v);
  const km = v.km != null ? `${new Intl.NumberFormat("es-AR").format(v.km)} km` : null;
  const precio = moneda(v);
  const destacados = [km, v.color ? `Color ${v.color}` : null, precio].filter((x): x is string => !!x);

  const titulo = recortar([nombre, km].filter(Boolean).join(" · "), LARGO_TITULO_ML);

  const lineas = [nombre + ".", ...destacados.filter((d) => d !== precio).map((d) => d + ".")];
  if (precio) lineas.push(`Precio: ${precio}.`);
  if (v.notas?.trim()) lineas.push(v.notas.trim());
  lineas.push("Consultá por el estado y la documentación: coordinamos una visita.");
  const descripcion = lineas.join("\n");

  const base = [nombre, km, precio].filter(Boolean).join(" · ");
  const llamadaAccion = opciones.whatsapp ? "Enviar mensaje por WhatsApp" : "Más información";
  const variantes = [
    `${base}. Escribinos y coordinamos una visita.`,
    `${nombre} disponible${km ? `, ${km}` : ""}. ${precio ? `${precio}. ` : ""}Consultanos ahora.`,
    `¿Buscás ${nombre}? ${km ? `Tiene ${km}. ` : ""}Preguntá por esta unidad.`,
  ];
  return {
    titulo,
    descripcion,
    textoPrincipalMeta: variantes[0],
    titularMeta: recortar(nombre, 40),
    llamadaAccion,
    destacados,
    variantes,
  };
}

// ---------- Límites de gasto y autorización ----------

export interface ReglasAgencia {
  /** Presupuesto diario máximo por campaña, en pesos. 0 = no se permite gastar. */
  presupuestoDiarioMaximo: number;
  /** Gasto total máximo por campaña. */
  gastoTotalMaximo: number;
  /** Duración máxima en días. */
  diasMaximos: number;
  /** Si es true, las campañas dentro de los límites se activan sin pedir confirmación cada vez. */
  autoActivar: boolean;
}

/** Por defecto no se gasta nada: la agencia tiene que autorizar límites a propósito. */
export const REGLAS_POR_DEFECTO: ReglasAgencia = {
  presupuestoDiarioMaximo: 0,
  gastoTotalMaximo: 0,
  diasMaximos: 0,
  autoActivar: false,
};

export interface PedidoCampania {
  objetivo: ObjetivoCampania;
  presupuestoDiario: number;
  dias: number;
}

export type Veredicto = { ok: true; total: number } | { ok: false; motivos: string[] };

export function validarCampania(p: PedidoCampania, r: ReglasAgencia): Veredicto {
  const m: string[] = [];
  if (!esObjetivo(p.objetivo)) m.push("Objetivo no válido");
  if (!Number.isFinite(p.presupuestoDiario) || p.presupuestoDiario <= 0) m.push("El presupuesto diario tiene que ser mayor que cero");
  if (!Number.isInteger(p.dias) || p.dias < 1) m.push("La duración tiene que ser de al menos 1 día");
  if (r.presupuestoDiarioMaximo <= 0 || r.gastoTotalMaximo <= 0 || r.diasMaximos <= 0) {
    m.push("La agencia todavía no autorizó límites de gasto");
  } else {
    if (p.presupuestoDiario > r.presupuestoDiarioMaximo) m.push(`El presupuesto diario supera el máximo autorizado (${r.presupuestoDiarioMaximo})`);
    if (p.dias > r.diasMaximos) m.push(`La duración supera el máximo autorizado (${r.diasMaximos} días)`);
    const total = p.presupuestoDiario * p.dias;
    if (total > r.gastoTotalMaximo) m.push(`El gasto total (${total}) supera el máximo autorizado (${r.gastoTotalMaximo})`);
  }
  return m.length ? { ok: false, motivos: m } : { ok: true, total: p.presupuestoDiario * p.dias };
}

/**
 * Clave de idempotencia: la misma agencia, vehículo, canal y versión del contenido dan siempre la misma clave,
 * así un reintento o un doble clic no crea una segunda publicación ni una segunda campaña.
 */
export function claveIdempotencia(agenciaId: string, vehiculoId: string, canal: Canal, contenido: string): string {
  let h = 0x811c9dc5;
  const s = `${agenciaId}|${vehiculoId}|${canal}|${contenido}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `pub-${canal}-${h.toString(16).padStart(8, "0")}`;
}

// ---------- Video ----------

export const TIPOS_VIDEO = ["video/mp4", "video/quicktime", "video/webm"] as const;
/** Tope de FINDCAR para subir el original; cada plataforma tiene el suyo y se valida antes de enviar. */
export const MAX_BYTES_VIDEO = 200 * 1024 * 1024;

export function validarVideo(mime: string, bytes: number): string | null {
  if (!(TIPOS_VIDEO as readonly string[]).includes(mime)) return "Subí un video MP4, MOV o WebM";
  if (!Number.isFinite(bytes) || bytes <= 0) return "El archivo está vacío";
  if (bytes > MAX_BYTES_VIDEO) return `El video pesa más de ${MAX_BYTES_VIDEO / 1024 / 1024} MB`;
  return null;
}
