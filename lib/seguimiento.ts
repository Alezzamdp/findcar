// Seguimiento de oportunidades: qué clientes se están enfriando aunque nadie se lo haya marcado. Complementa a «Te toca a ti»
// (consultas sin contestar, visitas sin resultado) y a «Pendientes» (tareas con fecha): acá va lo que NO tiene dueño ni fecha.
// Puro: sale de los clientes y del stock.

import { momentoDeHueco, ZONA } from "./agenda";
import type { Bd, Lead } from "./tipos";
import type { Vehiculo } from "./vehiculos";

const DIA = 86_400_000;
/** Días sin contacto y sin próxima acción para considerar que una oportunidad se enfría. */
export const DIAS_ENFRIANDO = 2;
/** Una pérdida por precio o «lo pensará» se puede retomar pasados estos días y hasta el límite. */
export const DIAS_MIN_RECUPERAR = 14;
export const DIAS_MAX_RECUPERAR = 90;

export type MotivoSeguimiento = "sinProximaAccion" | "autoVendido" | "recuperable";

export interface FilaSeguimiento {
  leadId: string;
  nombre: string;
  motivo: MotivoSeguimiento;
  texto: string;
  /** Días desde el último contacto (o desde el cierre, en «recuperable»). */
  dias: number;
}

export interface ProximaAccion {
  tipo: "visita" | "tarea";
  texto: string;
  /** AAAA-MM-DD, o null si la tarea no tiene fecha. */
  fecha: string | null;
}

/** Cuándo hubo el último movimiento con el cliente: su último mensaje o, si no hay, la última actualización. */
export function ultimoContacto(lead: Lead): number {
  const ultimoMensaje = lead.mensajes.reduce((m, x) => Math.max(m, x.ts), 0);
  return ultimoMensaje || lead.actualizadoEn;
}

/** La próxima acción: la visita agendada que todavía no pasó o, si no, la tarea pendiente más cercana (las sin fecha, al final). */
export function proximaAccion(lead: Lead, ahora: number, zona: string = ZONA): ProximaAccion | null {
  if (lead.visita && momentoDeHueco(lead.visita.id, zona) >= ahora) {
    return { tipo: "visita", texto: `Visita ${lead.visita.texto}`, fecha: lead.visita.id.slice(0, 10) };
  }
  const tareas = (lead.tareas ?? []).filter((t) => !t.hecha).sort((a, b) => (a.vence ?? "9999").localeCompare(b.vence ?? "9999"));
  return tareas[0] ? { tipo: "tarea", texto: tareas[0].texto, fecha: tareas[0].vence ?? null } : null;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** El modelo del auto de interés está en el texto que escribió el cliente («Toyota Hilux SRV» contiene «hilux»). */
function menciona(lead: Lead, v: Pick<Vehiculo, "modelo">): boolean {
  const modelo = norm(v.modelo.trim());
  return modelo.length >= 3 && norm(lead.datos.auto ?? "").includes(modelo);
}

export function seguimientoDeOportunidades(bd: Bd, vehiculos: Pick<Vehiculo, "modelo" | "marca" | "estado">[], ahora: Date, zona: string = ZONA): FilaSeguimiento[] {
  const t = ahora.getTime();
  const filas: FilaSeguimiento[] = [];
  for (const lead of Object.values(bd.leads)) {
    if (lead.estado === "spam") continue;
    const nombre = lead.nombre;
    if (lead.cierre === "no") {
      const dias = lead.cierreEn ? Math.floor((t - lead.cierreEn) / DIA) : -1;
      if (lead.motivoCierre && (lead.motivoCierre === "Precio" || lead.motivoCierre === "Se lo ha pensado") && dias >= DIAS_MIN_RECUPERAR && dias <= DIAS_MAX_RECUPERAR) {
        filas.push({ leadId: lead.id, nombre, motivo: "recuperable", dias, texto: `Se perdió por «${lead.motivoCierre.toLowerCase()}» hace ${dias} días: puede valer la pena retomarlo` });
      }
      continue;
    }
    if (lead.cierre === "si") continue;
    const dias = Math.floor((t - ultimoContacto(lead)) / DIA);
    // Preguntó por un modelo que ya se vendió y no queda otro igual disponible.
    const vendidos = vehiculos.filter((v) => v.estado === "vendido" && menciona(lead, v));
    const hayOtro = vehiculos.some((v) => v.estado !== "vendido" && vendidos.some((x) => norm(x.modelo) === norm(v.modelo)));
    if (vendidos.length > 0 && !hayOtro) {
      filas.push({ leadId: lead.id, nombre, motivo: "autoVendido", dias, texto: `Preguntó por ${lead.datos.auto}, que ya se vendió: ofrecele una alternativa` });
      continue;
    }
    if (!proximaAccion(lead, t, zona) && dias >= DIAS_ENFRIANDO) {
      filas.push({ leadId: lead.id, nombre, motivo: "sinProximaAccion", dias, texto: `Sin próxima acción hace ${dias} días: ponele una tarea o una visita` });
    }
  }
  const prioridad: Record<MotivoSeguimiento, number> = { autoVendido: 0, sinProximaAccion: 1, recuperable: 2 };
  return filas.sort((a, b) => prioridad[a.motivo] - prioridad[b.motivo] || b.dias - a.dias || a.nombre.localeCompare(b.nombre, "es"));
}
