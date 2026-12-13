import { randomUUID } from "node:crypto";
import { agenciaEnCurso, registrarMensaje } from "./bd";
import { logError } from "./log";
import type { Entrante, Lote } from "./tipos";

// Junta los mensajes seguidos de un número y cancela lo que se estaba contestando si entra otro.
// Cada agencia tiene su propio buzón (hilos, cola y generación): el mismo teléfono en dos agencias son dos
// conversaciones distintas, y lo que una agencia reinicie o borre no toca a la otra.
// Solo guarda lo pasajero: los datos están en la base de datos. Vive en globalThis porque Next puede
// cargar este módulo varias veces, una por cada ruta, y todas tienen que ver el mismo buzón.

const SILENCIO_MS = 1_500;
const MENSAJE_VIEJO_MS = 120_000;

export interface Ejecucion {
  controlador: AbortController;
  /** Ya se ha empezado a enviar: un mensaje nuevo no puede cancelarla. */
  enviando: boolean;
}

export type Procesador = (lote: Lote, ejecucion: Ejecucion) => Promise<void>;

interface Hilo {
  /** Mensajes de este número que aún no se han contestado. */
  acumulado: Entrante[];
  temporizador?: ReturnType<typeof setTimeout>;
  ejecucion?: Ejecucion;
}

/** El buzón de UNA agencia. */
class BuzonAgencia {
  hilos = new Map<string, Hilo>();
  /** De uno en uno: el agente decide con las reservas que ve al empezar, y dos a la vez podrían coger el mismo hueco. */
  cola: Promise<void> = Promise.resolve();
  /** Los mensajes entran de uno en uno: mientras se apunta uno en la base de datos, el siguiente espera. */
  entrada: Promise<unknown> = Promise.resolve();
  /** Cambia con cada reinicio: lo que estaba entrando en ese momento ya no cuenta. */
  generacion = 0;
  /** El valor del contador global en el último reinicio de esta agencia. */
  ultimoReinicio = 0;

  constructor(private readonly agenciaId: string) {}

  recibir(mensaje: Entrante, procesar: Procesador): Promise<boolean> {
    const generacion = this.generacion;
    const turno = this.entrada.then(() => this.admitir(mensaje, procesar, generacion));
    this.entrada = turno.catch(() => {});
    return turno;
  }

  private async admitir(mensaje: Entrante, procesar: Procesador, generacion: number): Promise<boolean> {
    if (!(await registrarMensaje(mensaje.wamid))) return false;
    if (generacion !== this.generacion) return false;
    if (Date.now() - mensaje.ts > MENSAJE_VIEJO_MS) return false;

    const { telefono } = mensaje;
    const hilo = this.hilos.get(telefono) ?? { acumulado: [] };
    this.hilos.set(telefono, hilo);
    hilo.acumulado.push(mensaje);

    // Si aún no se ha contestado, se cancela y se rehace con todos los mensajes juntos.
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();

    clearTimeout(hilo.temporizador);
    hilo.temporizador = setTimeout(() => this.cerrarLote(telefono, procesar), SILENCIO_MS);
    return true;
  }

  cerrarLote(telefono: string, procesar: Procesador): void {
    const hilo = this.hilos.get(telefono);
    if (!hilo || hilo.acumulado.length === 0) return;
    const lote: Lote = { loteId: randomUUID(), agenciaId: this.agenciaId, telefono, mensajes: [...hilo.acumulado] };
    const ejecucion: Ejecucion = { controlador: new AbortController(), enviando: false };
    hilo.ejecucion = ejecucion;
    this.cola = this.cola.then(() => procesar(lote, ejecucion)).catch((error) => logError("al procesar un lote", error));
  }

  empezarEnvio(ejecucion: Ejecucion, lote: Lote): void {
    ejecucion.enviando = true;
    const hilo = this.hilos.get(lote.telefono);
    if (!hilo) return;
    const contestados = new Set(lote.mensajes.map((m) => m.wamid));
    hilo.acumulado = hilo.acumulado.filter((m) => !contestados.has(m.wamid));
  }

  tomarControl(telefono: string, procesar: Procesador): void {
    const hilo = this.hilos.get(telefono);
    if (!hilo?.ejecucion || hilo.ejecucion.enviando) return;
    hilo.ejecucion.controlador.abort();
    clearTimeout(hilo.temporizador);
    this.cerrarLote(telefono, procesar);
  }

  olvidar(telefono: string): void {
    const hilo = this.hilos.get(telefono);
    if (!hilo) return;
    clearTimeout(hilo.temporizador);
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();
    this.hilos.delete(telefono);
  }

  reiniciar(marca: number): void {
    this.generacion++;
    this.ultimoReinicio = marca;
    for (const hilo of this.hilos.values()) {
      clearTimeout(hilo.temporizador);
      hilo.ejecucion?.controlador.abort();
    }
    this.hilos.clear();
  }
}

/**
 * Los buzones de todas las agencias. Los métodos que reciben `agenciaId` trabajan solo en el de esa agencia;
 * `recibir` toma la agencia del ámbito en curso (la que resolvió el webhook).
 */
class Buzon {
  private readonly porAgencia = new Map<string, BuzonAgencia>();
  /** Cuenta los reinicios de cualquier agencia: sirve para saber si hubo uno mientras se resolvía la agencia. */
  private reinicios = 0;

  private de(agenciaId: string): BuzonAgencia {
    let b = this.porAgencia.get(agenciaId);
    if (!b) this.porAgencia.set(agenciaId, (b = new BuzonAgencia(agenciaId)));
    return b;
  }

  /** Devuelve false si es un duplicado o un reintento antiguo de Meta. */
  async recibir(mensaje: Entrante, procesar: Procesador): Promise<boolean> {
    const antes = this.reinicios;
    const buzon = this.de(await agenciaEnCurso());
    // Si esta agencia se reinició mientras se resolvía a quién pertenece el mensaje, ya no cuenta.
    if (buzon.ultimoReinicio > antes) return false;
    return buzon.recibir(mensaje, procesar);
  }

  /** Marca el punto sin retorno: lo que lleva este lote ya está contestado. */
  empezarEnvio(ejecucion: Ejecucion, lote: Lote): void {
    this.de(lote.agenciaId).empezarEnvio(ejecucion, lote);
  }

  /**
   * Alguien del equipo coge la conversación desde el panel. Si el asistente le estaba contestando y
   * aún no ha enviado nada, se cancela, y esos mensajes se vuelven a procesar: se guardan y, como ya
   * los lleva una persona, no se contestan.
   */
  tomarControl(agenciaId: string, telefono: string, procesar: Procesador): void {
    this.de(agenciaId).tomarControl(telefono, procesar);
  }

  /**
   * Se borran los datos de un cliente (RGPD): lo que quedaba por contestar de ese número en ESA agencia se tira
   * sin procesarlo. Lo que ya se está enviando se deja terminar. Las demás agencias y números no se tocan.
   */
  olvidar(agenciaId: string, telefono: string): void {
    this.de(agenciaId).olvidar(telefono);
  }

  /** Reinicia solo el buzón de esa agencia. */
  reiniciar(agenciaId: string): void {
    this.de(agenciaId).reiniciar(++this.reinicios);
  }
}

const global_ = globalThis as unknown as { __buzon?: Buzon };

export const buzon = (global_.__buzon ??= new Buzon());
