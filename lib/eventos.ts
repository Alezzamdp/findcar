// Los avisos del servidor al panel: qué ha cambiado, quién acaba de llegar y a quién se está
// contestando. Solo en el servidor. El estado vive en globalThis porque Next puede cargar este
// módulo una vez por cada ruta, y todas tienen que oír lo mismo.

import type { Cambio, Llegada, LlegadaFallida, TipoCambio } from "./api-tipos";

/** `agenciaId` ausente = aviso del servidor entero (no de una agencia): llega a todos los oyentes. */
export type EventoServidor = (
  | { tipo: "cambio"; cambio: Cambio }
  | { tipo: "llegada"; llegada: Llegada }
  | { tipo: "llegada-fallida"; fallo: LlegadaFallida }
) & { agenciaId?: string };

/** Los cambios del mismo tipo que llegan en este margen salen juntos, en un solo aviso. */
const MARGEN_MS = 50;
/** Una marca de «escribiendo» que nadie quita deja de contar pasado este tiempo. */
const CADUCIDAD_ESCRIBIENDO_MS = 60_000;

interface Estado {
  rev: number;
  pendientes: Map<string, ReturnType<typeof setTimeout>>;
  cambios: Set<{ f: (c: Cambio) => void; agenciaId?: string }>;
  servidor: Set<{ f: (e: EventoServidor) => void; agenciaId?: string }>;
  escribiendo: Map<string, number>;
  webhooks: { valido: number | null; rechazado: number | null };
}

const global_ = globalThis as unknown as { __eventos?: Estado };

function estado(): Estado {
  global_.__eventos ??= {
    rev: 0,
    pendientes: new Map(),
    cambios: new Set(),
    servidor: new Set(),
    escribiendo: new Map(),
    webhooks: { valido: null, rechazado: null },
  };
  return global_.__eventos;
}

/** Un oyente que falla no impide que les llegue a los demás. */
function repartir<T>(oyentes: Set<{ f: (x: T) => void; agenciaId?: string }>, valor: T, agenciaId?: string): void {
  for (const oyente of [...oyentes]) {
    // Un oyente de una agencia no oye lo de otra. Lo que no es de ninguna agencia llega a todos.
    if (agenciaId !== undefined && oyente.agenciaId !== undefined && oyente.agenciaId !== agenciaId) continue;
    try {
      oyente.f(valor);
    } catch {
      // Lo que haga mal un oyente es cosa suya.
    }
  }
}

function emitirServidor(evento: EventoServidor): void {
  repartir(estado().servidor, evento, evento.agenciaId);
}

/** Avisa de que algo de ese tipo ha cambiado en esa agencia. Varios avisos seguidos del mismo tipo y agencia salen en uno. */
export function avisarCambio(tipo: TipoCambio, agenciaId?: string): void {
  const e = estado();
  const clave = `${agenciaId ?? ""}|${tipo}`;
  if (e.pendientes.has(clave)) return;
  const temporizador = setTimeout(() => {
    e.pendientes.delete(clave);
    e.rev += 1;
    const cambio: Cambio = { tipo, rev: e.rev };
    repartir(e.cambios, cambio, agenciaId);
    emitirServidor({ tipo: "cambio", cambio, agenciaId });
  }, MARGEN_MS);
  (temporizador as { unref?: () => void }).unref?.();
  e.pendientes.set(clave, temporizador);
}

export function escucharCambios(f: (c: Cambio) => void, agenciaId?: string): () => void {
  const oyentes = estado().cambios;
  const oyente = { f, agenciaId };
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** Acaba de llegar alguien: sale en el momento, sin juntarse con nada. */
export function avisarLlegada(l: Llegada, agenciaId?: string): void {
  emitirServidor({ tipo: "llegada", llegada: l, agenciaId });
}

export function avisarLlegadaFallida(f: LlegadaFallida, agenciaId?: string): void {
  emitirServidor({ tipo: "llegada-fallida", fallo: f, agenciaId });
}

export function escucharServidor(f: (e: EventoServidor) => void, agenciaId?: string): () => void {
  const oyentes = estado().servidor;
  const oyente = { f, agenciaId };
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** El asistente empieza o deja de contestar a ese lead (de esa agencia: dos agencias pueden tener el mismo id). */
export function marcarEscribiendo(leadId: string, activo: boolean, agenciaId?: string): void {
  const e = estado();
  const clave = `${agenciaId ?? ""}|${leadId}`;
  if (activo) e.escribiendo.set(clave, Date.now());
  else e.escribiendo.delete(clave);
  avisarCambio("escribiendo", agenciaId);
}

/** Los leads de esa agencia a los que el asistente está contestando ahora mismo. */
export function leadsEscribiendo(agenciaId?: string): string[] {
  const e = estado();
  const ahora = Date.now();
  const prefijo = `${agenciaId ?? ""}|`;
  const vivos: string[] = [];
  for (const [clave, desde] of e.escribiendo) {
    if (ahora - desde > CADUCIDAD_ESCRIBIENDO_MS) e.escribiendo.delete(clave);
    else if (clave.startsWith(prefijo)) vivos.push(clave.slice(prefijo.length));
  }
  return vivos;
}

export function registrarWebhook(r: "valido" | "rechazado"): void {
  estado().webhooks[r] = Date.now();
}

export function ultimosWebhooks(): { valido: number | null; rechazado: number | null } {
  const { valido, rechazado } = estado().webhooks;
  return { valido, rechazado };
}
