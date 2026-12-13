import { createHash, randomBytes } from "node:crypto";
import { ambitoEnCurso, type Ambito, cargarAmbito, conAmbito, ErrorPermiso, exigir, modoSaas, puede } from "./agencia-actual";
import type { DatosDeCliente } from "./api-tipos";
import {
  type ConfiguracionGuardada,
  type CopiaInstrucciones,
  type CopiasInstrucciones,
  CUERPO_POR_DEFECTO,
  CUERPOS_CONOCIDOS,
  LIMITES,
  normalizarGuardada,
} from "./configuracion";
import { type Conexion, type Consultas, conectar, queBaseDeDatos } from "./conexion";
import { conContexto, type Contexto } from "./contexto";
import { avisarCambio } from "./eventos";
import { log, recortar } from "./log";
import { migrar } from "./migraciones";
import { esEjemplo, NOMBRE_ETAPA } from "./negocio";
import { formatoImporte } from "./regional";
import { crearSemilla, OPCIONES_POR_DEFECTO } from "./semilla";
import type { OpcionesSemilla, SemillaGenerada } from "./semillas/tipos";
import { autoParaAsistente, type AutoParaAsistente, type DatosVehiculoNuevo, type EventoVehiculo, type Vehiculo } from "./vehiculos";
import type {
  Ajustes,
  Actividad,
  Bd,
  CambioEntrega,
  CambiosFicha,
  CambiosProyecto,
  Cierre,
  EstadoEntrega,
  EstadoLead,
  EstadoObra,
  FuenteLead,
  Hueco,
  Lead,
  Mensaje,
  MotivoNoSigue,
  Mutacion,
  Nota,
  Proyecto,
  Reserva,
  Tarea,
} from "./tipos";

// La base de datos del CRM: Postgres, en PGlite (la carpeta `datos`) o en Supabase. El esquema lo crean las
// migraciones de `migraciones/` (lib/migraciones.ts), no este archivo. Todo es MULTIAGENCIA:
//  - cada función de aquí trabaja en el ámbito de UNA agencia (lib/agencia-actual.ts), que decide el servidor
//    a partir de la sesión o del webhook, nunca el navegador;
//  - cada función es UNA transacción con el rol app_crm (sin BYPASSRLS) y el contexto firmado (lib/contexto.ts);
//  - además de RLS, TODA consulta filtra por `agencia_id` y los identificadores de las tablas son compuestos:
//    dos agencias pueden tener el mismo teléfono, el mismo hueco de visita o el mismo código de vehículo.
// Mientras no haya inicio de sesión con varios usuarios, lo que se ejecuta sin ámbito explícito trabaja en la
// «agencia local» (la primera agencia activa) con su propietario: es el modo de siempre, de una sola agencia.


interface FilaLead {
  id: string;
  telefono: string;
  perfil_id: string;
  perfil_nombre: string;
  nombre: string;
  email: string | null;
  zona: string | null;
  origen: Lead["origen"];
  estado: Lead["estado"];
  datos: Record<string, string>;
  huecos_ofrecidos: Hueco[];
  motivo_persona: string | null;
  motivo_spam: string | null;
  ms_primer_whatsapp: number | null;
  presupuesto: number | null;
  cobrado: number | null;
  etiquetas: string[];
  ejemplo: boolean;
  creado_en: number;
  actualizado_en: number;
  cambio_estado_en: number;
  silenciado_en: number | null;
  fuente: FuenteLead | null;
  ms_primera_respuesta: number | null;
  cierre: Cierre | null;
  cierre_en: number | null;
  motivo_cierre: MotivoNoSigue | null;
  vuelta_vista_en: number | null;
}

interface FilaMensaje {
  lead_id: string;
  id: string;
  de: Mensaje["de"];
  texto: string;
  ts: number;
  plantilla: boolean;
  audio: boolean;
  manual: boolean;
  entrega: EstadoEntrega | null;
  fallo: string | null;
  plantilla_nombre: string | null;
}

interface FilaVisita {
  hueco_id: string;
  lead_id: string;
  texto: string;
  nombre: string;
  perfil_nombre: string;
  prueba: boolean;
}

interface FilaNota {
  id: string;
  lead_id: string;
  texto: string;
  ts: number;
}

interface FilaTarea {
  id: string;
  lead_id: string;
  texto: string;
  vence: string | null;
  hecha: boolean;
  ts: number;
}

interface FilaActividad {
  id: string;
  lead_id: string;
  texto: string;
  ts: number;
}

interface FilaProyecto {
  id: string;
  foto: number;
  tipo: string;
  barrio: string;
  estado: EstadoObra;
  avance: number;
  descripcion: string;
  lead_id: string | null;
}

function aProyecto(f: FilaProyecto): Proyecto {
  return {
    id: f.id,
    foto: Number(f.foto),
    tipo: f.tipo,
    barrio: f.barrio,
    estado: f.estado,
    avance: Number(f.avance),
    descripcion: f.descripcion,
    ...(f.lead_id ? { leadId: f.lead_id } : {}),
  };
}

/** Cualquier número fijo vale: es la llave para que dos procesos no preparen la base a la vez. */
const LLAVE_ESQUEMA = 7_301_224;

interface EstadoGlobal {
  __bd?: Promise<Conexion>;
  /** La clave con la que se firman los contextos de esta base. Solo en memoria del servidor. */
  __ctxClave?: string;
  /** El ámbito de la agencia local (modo de una sola agencia). */
  __ambitoLocal?: Promise<Ambito>;
  /** Solo pruebas: false = las consultas no pasan al rol app_crm, para comprobar los filtros de la propia capa. */
  __usarRolApp?: boolean;
}
const global_ = globalThis as unknown as EstadoGlobal;

/** Solo para pruebas: quita o pone el cambio al rol app_crm (RLS). Producción siempre lo tiene puesto. */
export function configurarCapaDeDatos(o: { usarRolApp: boolean }): void {
  global_.__usarRolApp = o.usarRolApp;
}

/** Se conecta al primer uso: `next build` carga las rutas y no debe conectarse. */
function abrir(): Promise<Conexion> {
  // Una conexión nueva es una base nueva: el ámbito local de la anterior no vale.
  if (!global_.__bd) global_.__ambitoLocal = undefined;
  global_.__bd ??= preparar().catch((error) => {
    // Sin internet, con la cadena mal puesta o con otro CRM abierto: la siguiente petición lo vuelve a intentar.
    global_.__bd = undefined;
    global_.__ambitoLocal = undefined;
    throw error;
  });
  return global_.__bd;
}

/** La conexión privilegiada del servidor: solo para migraciones, ámbitos y tareas de administración. */
export function conexionBd(): Promise<Conexion> {
  return abrir();
}

/**
 * Las opciones de los ejemplos cuando nadie las da: el arranque y el reinicio sin configuración.
 * La plantilla sigue la regla E1: con PLANTILLA o PLANTILLA_IDIOMA en .env, el cuerpo de esa plantilla.
 * No lee agente.md ni la caché de la configuración: se llama dentro de la transacción del arranque.
 */
function opcionesPorDefecto(): OpcionesSemilla {
  const plantilla =
    process.env.PLANTILLA || process.env.PLANTILLA_IDIOMA
      ? (CUERPOS_CONOCIDOS[process.env.PLANTILLA || "solicitud_recibida"] ?? CUERPO_POR_DEFECTO)
      : OPCIONES_POR_DEFECTO.plantilla;
  return { ...OPCIONES_POR_DEFECTO, negocio: process.env.NOMBRE_NEGOCIO || "Estudio de reformas", plantilla };
}

/** El correo del usuario interno del panel de una sola agencia (no es una persona real ni inicia sesión). */
const EMAIL_PANEL_LOCAL = "panel@local.invalid";

async function preparar(): Promise<Conexion> {
  const bd = await conectar();
  let sembrada = false;
  try {
    await migrar(bd);
    // La clave del contexto: con un servidor compartido (Supabase) viene del entorno y es la misma para todas las
    // instancias; en local (un solo proceso) se genera al arrancar y no sale de la memoria.
    const motor = queBaseDeDatos();
    const delEntorno = process.env.CTX_SECRETO;
    if (motor.motor === "supabase" && (!delEntorno || delEntorno.length < 32)) {
      throw new Error("Con Supabase hace falta CTX_SECRETO (mínimo 32 caracteres) en el entorno del servidor");
    }
    const clave = delEntorno && delEntorno.length >= 32 ? delEntorno : randomBytes(32).toString("hex");
    const [ya] = await bd.filas("SELECT 1 FROM private.ctx_claves WHERE clave = convert_to($1, 'UTF8') AND activa", [clave]);
    if (!ya) await bd.filas("SELECT private.fijar_clave_ctx($1, $2)", [clave, motor.motor !== "supabase"]);
    global_.__ctxClave = clave;
    // En modo SaaS no hay agencia local: las agencias las da de alta la plataforma.
    sembrada = modoSaas() ? false : await asegurarAgenciaLocal(bd);
    if (modoSaas()) await (await import("./demo-saas")).sembrarDemo(bd);
  } catch (error) {
    await bd.cerrar().catch(() => {});
    throw error;
  }
  if (sembrada) avisarCambio("leads");
  return bd;
}

/**
 * Modo de una sola agencia: si no hay ninguna agencia, crea la «principal» (con los ejemplos de siempre) y
 * se asegura de que tenga un propietario interno para el panel. Devuelve si ha cargado los ejemplos.
 */
async function asegurarAgenciaLocal(bd: Conexion): Promise<boolean> {
  let sembrada = false;
  await bd.transaccion(async (c) => {
    await c.filas("SELECT pg_advisory_xact_lock($1)", [LLAVE_ESQUEMA]);
    let [agencia] = await c.filas<{ id: string }>("SELECT id FROM agencias WHERE estado = 'activa' ORDER BY creada_en, id LIMIT 1");
    if (!agencia) {
      const [hay] = await c.filas("SELECT 1 FROM agencias LIMIT 1");
      if (hay) return; // Hay agencias, pero ninguna activa: no se inventa otra.
      [agencia] = await c.filas<{ id: string }>("INSERT INTO agencias (slug, nombre) VALUES ('principal', 'Agencia principal') RETURNING id");
      await c.ejecutar("INSERT INTO agencia_conexiones (agencia_id) VALUES ($1)", [agencia.id]);
    }
    await c.ejecutar("INSERT INTO usuarios (email, nombre) VALUES ($1, 'Panel') ON CONFLICT (email) DO NOTHING", [EMAIL_PANEL_LOCAL]);
    const [panel] = await c.filas<{ id: string }>("SELECT id FROM usuarios WHERE email = $1", [EMAIL_PANEL_LOCAL]);
    await c.ejecutar(
      "INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'propietario') ON CONFLICT (agencia_id, usuario_id) DO UPDATE SET rol = 'propietario', activa = true",
      [agencia.id, panel.id],
    );
    // La primera vez no hay nada guardado: se crean los ejemplos. Después, nunca más al arrancar.
    if (await c.ejecutar("INSERT INTO ajustes (agencia_id, leads_prueba) VALUES ($1, true) ON CONFLICT DO NOTHING", [agencia.id])) {
      const o = opcionesPorDefecto();
      await insertarSemilla(c, agencia.id, crearSemilla(o.negocio, new Date(), o));
      await c.ejecutar("UPDATE ajustes SET ejemplos_de = $1 WHERE agencia_id = $2", [o.sector, agencia.id]);
      sembrada = true;
    }
  });
  return sembrada;
}

/** El ámbito de la agencia local: su propietario interno. Se construye una vez por conexión. */
function ambitoLocal(bd: Conexion): Promise<Ambito> {
  global_.__ambitoLocal ??= (async () => {
    const [f] = await bd.filas<{ agencia_id: string; usuario_id: string }>(
      `SELECT m.agencia_id, m.usuario_id FROM membresias m JOIN usuarios u ON u.id = m.usuario_id JOIN agencias a ON a.id = m.agencia_id
       WHERE u.email = $1 AND m.activa AND a.estado = 'activa' ORDER BY a.creada_en, a.id LIMIT 1`,
      [EMAIL_PANEL_LOCAL],
    );
    if (!f) throw new Error("No hay ninguna agencia activa para el panel local");
    return cargarAmbito(bd, { via: "usuario", usuarioId: f.usuario_id, agenciaId: f.agencia_id });
  })().catch((e) => {
    global_.__ambitoLocal = undefined;
    throw e;
  });
  return global_.__ambitoLocal;
}

/** Con qué ámbito se ejecuta lo que se pide: el explícito (sesión o webhook) o, en una sola agencia, el local. */
async function ambitoActual(bd: Conexion): Promise<Ambito> {
  const explicito = ambitoEnCurso();
  if (explicito) return explicito;
  if (modoSaas()) {
    // Sin sesión válida y agencia elegida no hay datos: nunca se cae en la agencia local.
    return (await import("./sesion-saas")).ambitoDeLaPeticion();
  }
  return ambitoLocal(bd);
}

/** La agencia en la que se está trabajando (para rutas que necesitan saberlo). */
export async function agenciaEnCurso(): Promise<string> {
  return (await ambitoActual(await abrir())).agenciaId;
}

/** Lo que recibe cada función: la transacción ya con rol y contexto, la agencia y los permisos. */
export interface Alcance {
  q: Consultas;
  ag: string;
  ambito: Ambito;
}

/** UNA transacción, con el rol app_crm, el contexto firmado y la agencia del ámbito. */
export async function enAgencia<T>(trabajo: (a: Alcance) => Promise<T>): Promise<T> {
  const bd = await abrir();
  const ambito = await ambitoActual(bd);
  return conContexto(bd, ambito.ctx, (q) => trabajo({ q, ag: ambito.agenciaId, ambito }), global_.__ctxClave, {
    rol: global_.__usarRolApp !== false,
  });
}

/**
 * Ejecuta el trabajo en UNA transacción con el contexto firmado dado (identidad, plataforma, resolución…) y el
 * rol app_crm. Es la puerta de lib/saas.ts a la base de datos: nunca recibe un agencia_id del navegador.
 */
export async function enContexto<T>(ctx: Contexto, trabajo: (q: Consultas) => Promise<T>): Promise<T> {
  const bd = await abrir();
  return conContexto(bd, ctx, trabajo, global_.__ctxClave, { rol: global_.__usarRolApp !== false });
}

/** La resolución del webhook y las páginas públicas no tienen agencia propia: usan la vía «resolucion». */
async function enResolucion<T>(trabajo: (q: Consultas) => Promise<T>): Promise<T> {
  const bd = await abrir();
  const ctx: Contexto = { via: "resolucion" };
  return conContexto(bd, ctx, trabajo, global_.__ctxClave, { rol: global_.__usarRolApp !== false });
}

/** El JSON va como texto y lo convierte Postgres (`$1::text::jsonb`): así los dos motores lo pasan igual. */
const json = (valor: unknown) => JSON.stringify(valor);

/** Qué agencia es la dueña de un número de WhatsApp (solo números verificados por la plataforma). */
export async function resolverAgenciaPorNumero(phoneNumberId: string): Promise<string | null> {
  return enResolucion(async (q) => (await q.filas<{ r: string | null }>("SELECT private.resolver_agencia_por_numero($1) AS r", [phoneNumberId]))[0]?.r ?? null);
}

/**
 * A qué agencia pertenece lo que llega a un webhook de Meta: la dueña del número (`phone_number_id`) si la
 * plataforma lo ha verificado. Compatibilidad con una sola agencia: si hay una única agencia activa y ningún número
 * verificado en todo el servidor, es la agencia local. Cualquier otro caso devuelve null y el aviso se ignora.
 */
export async function resolverAgenciaDeWebhook(phoneNumberId: string | undefined): Promise<string | null> {
  if (phoneNumberId) {
    const dueña = await resolverAgenciaPorNumero(phoneNumberId);
    if (dueña) return dueña;
  }
  const bd = await abrir();
  const f = await bd.filas<{ id: string }>(
    `SELECT a.id FROM agencias a WHERE a.estado = 'activa'
       AND NOT EXISTS (SELECT 1 FROM agencia_conexiones c WHERE c.whatsapp_verificado_en IS NOT NULL)`,
  );
  return f.length === 1 ? f[0].id : null;
}

/** Ejecuta `fn` como el sistema (webhook o asistente) de una agencia: sin usuario y sin acceso a costos. */
export async function comoSistema<T>(agenciaId: string, fn: () => Promise<T>): Promise<T> {
  const ambito = await cargarAmbito(await abrir(), { via: "sistema", agenciaId });
  return conAmbito(ambito, fn);
}

// ---- Lectura ----


function aMensaje(f: FilaMensaje): Mensaje {
  return {
    id: f.id,
    de: f.de,
    texto: f.texto,
    ts: Number(f.ts),
    ...(f.plantilla ? { plantilla: true } : {}),
    ...(f.audio ? { audio: true } : {}),
    ...(f.manual ? { manual: true } : {}),
    ...(f.entrega ? { entrega: f.entrega } : {}),
    ...(f.fallo ? { fallo: f.fallo } : {}),
    ...(f.plantilla_nombre ? { nombrePlantilla: f.plantilla_nombre } : {}),
  };
}

function aReserva(f: FilaVisita): Reserva {
  return {
    huecoId: f.hueco_id,
    texto: f.texto,
    leadId: f.lead_id,
    nombre: f.nombre,
    perfilNombre: f.perfil_nombre,
    ...(f.prueba ? { prueba: true } : {}),
  };
}

function aNota(f: FilaNota): Nota {
  return { id: f.id, texto: f.texto, ts: Number(f.ts) };
}

function aTarea(f: FilaTarea): Tarea {
  return { id: f.id, texto: f.texto, hecha: f.hecha, ts: Number(f.ts), ...(f.vence ? { vence: f.vence } : {}) };
}

function aActividad(f: FilaActividad): Actividad {
  return { id: f.id, texto: f.texto, ts: Number(f.ts) };
}

function aLead(
  f: FilaLead,
  mensajes: Mensaje[],
  reserva?: Reserva,
  notas: Nota[] = [],
  tareas: Tarea[] = [],
  actividad: Actividad[] = [],
): Lead {
  const visita: Hueco | undefined = reserva && { id: reserva.huecoId, texto: reserva.texto };
  return {
    id: f.id,
    telefono: f.telefono,
    perfilId: f.perfil_id,
    perfilNombre: f.perfil_nombre,
    nombre: f.nombre,
    origen: f.origen,
    estado: f.estado,
    datos: f.datos,
    mensajes,
    creadoEn: Number(f.creado_en),
    actualizadoEn: Number(f.actualizado_en),
    cambioEstadoEn: Number(f.cambio_estado_en),
    huecosOfrecidos: f.huecos_ofrecidos,
    ...(f.email ? { email: f.email } : {}),
    ...(f.zona ? { zona: f.zona } : {}),
    ...(f.ms_primer_whatsapp !== null ? { msPrimerWhatsApp: Number(f.ms_primer_whatsapp) } : {}),
    ...(visita ? { visita } : {}),
    ...(f.motivo_persona ? { motivoPersona: f.motivo_persona } : {}),
    ...(f.motivo_spam ? { motivoSpam: f.motivo_spam } : {}),
    ...(f.presupuesto !== null ? { presupuesto: Number(f.presupuesto) } : {}),
    ...(f.cobrado !== null ? { cobrado: Number(f.cobrado) } : {}),
    ...(notas.length ? { notas } : {}),
    ...(tareas.length ? { tareas } : {}),
    ...(f.etiquetas.length ? { etiquetas: f.etiquetas } : {}),
    ...(f.ejemplo ? { ejemplo: true } : {}),
    ...(actividad.length ? { actividad } : {}),
    ...(f.silenciado_en != null ? { silenciadoEn: Number(f.silenciado_en) } : {}),
    ...(f.fuente ? { fuente: f.fuente } : {}),
    ...(f.ms_primera_respuesta != null ? { msPrimeraRespuesta: Number(f.ms_primera_respuesta) } : {}),
    ...(f.cierre ? { cierre: f.cierre } : {}),
    ...(f.cierre_en != null ? { cierreEn: Number(f.cierre_en) } : {}),
    ...(f.motivo_cierre ? { motivoCierre: f.motivo_cierre } : {}),
    ...(f.vuelta_vista_en != null ? { vueltaVistaEn: Number(f.vuelta_vista_en) } : {}),
  };
}

export async function leerReservas(): Promise<Reserva[]> {
  return enAgencia(async ({ q, ag }) => (await leerReservasEn(q, ag)).map(aReserva));
}

async function leerReservasEn(q: Consultas, ag: string): Promise<FilaVisita[]> {
  return q.filas<FilaVisita>("SELECT * FROM visitas WHERE agencia_id = $1 ORDER BY hueco_id", [ag]);
}

export async function leerLead(id: string): Promise<Lead | undefined> {
  return enAgencia(async ({ q, ag }) => {
    const [[fila], mensajes, [visita], notas, tareas, actividad] = await Promise.all([
      q.filas<FilaLead>("SELECT * FROM leads WHERE agencia_id = $1 AND id = $2", [ag, id]),
      q.filas<FilaMensaje>("SELECT * FROM mensajes WHERE agencia_id = $1 AND lead_id = $2 ORDER BY orden", [ag, id]),
      q.filas<FilaVisita>("SELECT * FROM visitas WHERE agencia_id = $1 AND lead_id = $2", [ag, id]),
      q.filas<FilaNota>("SELECT * FROM notas WHERE agencia_id = $1 AND lead_id = $2 ORDER BY ts, id", [ag, id]),
      q.filas<FilaTarea>("SELECT * FROM tareas WHERE agencia_id = $1 AND lead_id = $2 ORDER BY ts, id", [ag, id]),
      q.filas<FilaActividad>("SELECT * FROM actividad WHERE agencia_id = $1 AND lead_id = $2 ORDER BY ts, id", [ag, id]),
    ]);
    if (!fila) return undefined;
    return aLead(fila, mensajes.map(aMensaje), visita && aReserva(visita), notas.map(aNota), tareas.map(aTarea), actividad.map(aActividad));
  });
}

interface FilaAjustes {
  leads_prueba: boolean;
  ejemplos_de: string | null;
  configuracion: unknown;
}

/**
 * Todo lo que enseña el panel y la configuración guardada, de una vez. De los ajustes nunca se leen
 * los logos ni las copias de las instrucciones: pueden pesar y el panel lee esto cada 3 s.
 */
export async function leerBdYGuardada(): Promise<{ bd: Bd; guardada: unknown }> {
  return enAgencia(async ({ q, ag }) => {
    const [reservasFilas, filasMensajes, filasLeads, filasNotas, filasTareas, filasActividad, filasProyectos, [fila]] = await Promise.all([
      leerReservasEn(q, ag),
      q.filas<FilaMensaje>("SELECT * FROM mensajes WHERE agencia_id = $1 ORDER BY orden", [ag]),
      q.filas<FilaLead>("SELECT * FROM leads WHERE agencia_id = $1 ORDER BY creado_en, id", [ag]),
      q.filas<FilaNota>("SELECT * FROM notas WHERE agencia_id = $1 ORDER BY ts, id", [ag]),
      q.filas<FilaTarea>("SELECT * FROM tareas WHERE agencia_id = $1 ORDER BY ts, id", [ag]),
      q.filas<FilaActividad>("SELECT * FROM actividad WHERE agencia_id = $1 ORDER BY ts, id", [ag]),
      q.filas<FilaProyecto>("SELECT * FROM proyectos WHERE agencia_id = $1 ORDER BY foto", [ag]),
      q.filas<FilaAjustes>("SELECT leads_prueba, ejemplos_de, configuracion FROM ajustes WHERE agencia_id = $1", [ag]),
    ]);
    const reservas = reservasFilas.map(aReserva);
    const porLead = new Map(reservas.map((r) => [r.leadId, r]));
    const mensajes = new Map<string, Mensaje[]>();
    for (const f of filasMensajes) {
      const lista = mensajes.get(f.lead_id) ?? [];
      lista.push(aMensaje(f));
      mensajes.set(f.lead_id, lista);
    }
    const notas = new Map<string, Nota[]>();
    for (const f of filasNotas) notas.set(f.lead_id, [...(notas.get(f.lead_id) ?? []), aNota(f)]);
    const tareas = new Map<string, Tarea[]>();
    for (const f of filasTareas) tareas.set(f.lead_id, [...(tareas.get(f.lead_id) ?? []), aTarea(f)]);
    const actividad = new Map<string, Actividad[]>();
    for (const f of filasActividad) actividad.set(f.lead_id, [...(actividad.get(f.lead_id) ?? []), aActividad(f)]);
    const leads: Bd["leads"] = {};
    for (const f of filasLeads) {
      leads[f.id] = aLead(f, mensajes.get(f.id) ?? [], porLead.get(f.id), notas.get(f.id) ?? [], tareas.get(f.id) ?? [], actividad.get(f.id) ?? []);
    }
    // Una base de antes de la v1.0 no sabe de qué sector son sus ejemplos: entonces eran siempre de reformas.
    const ejemplosDe = fila?.ejemplos_de || (Object.values(leads).some(esEjemplo) ? "reformas" : null);
    const ajustes: Ajustes = { leadsPrueba: fila?.leads_prueba === true, ...(ejemplosDe ? { ejemplosDe } : {}) };
    return { bd: { leads, reservas, ajustes, proyectos: filasProyectos.map(aProyecto) }, guardada: fila?.configuracion ?? {} };
  });
}

/** Todo lo que enseña el panel. */
export async function leerBd(): Promise<Bd> {
  return (await leerBdYGuardada()).bd;
}

/** La configuración del negocio tal como está guardada, o `{}`. */
export async function leerConfiguracionGuardada(): Promise<unknown> {
  return enAgencia(async ({ q, ag }) => {
    const [fila] = await q.filas<{ configuracion: unknown }>("SELECT configuracion FROM ajustes WHERE agencia_id = $1", [ag]);
    return fila?.configuracion ?? {};
  });
}

/**
 * Cambia la configuración guardada sin pisar otro cambio a la vez: lee con FOR UPDATE, aplica `f` y
 * guarda el resultado entero (nunca `||` ni `jsonb_set`: no llegan a las claves de dentro). Con
 * `o.renombrar`, en la misma transacción, el nombre del negocio de ese perfil en sus leads y visitas.
 */
export async function modificarConfiguracionGuardada(
  f: (actual: unknown) => ConfiguracionGuardada,
  o?: { renombrar?: { perfilId: string; nombre: string } },
): Promise<ConfiguracionGuardada> {
  const { resultado, ag } = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    const [fila] = await q.filas<{ configuracion: unknown }>("SELECT configuracion FROM ajustes WHERE agencia_id = $1 FOR UPDATE", [ag]);
    const resultado = f(fila?.configuracion ?? {});
    await q.ejecutar("UPDATE ajustes SET configuracion = $1::text::jsonb WHERE agencia_id = $2", [json(resultado), ag]);
    if (o?.renombrar) {
      const { perfilId, nombre } = o.renombrar;
      await q.ejecutar("UPDATE leads SET perfil_nombre = $3 WHERE agencia_id = $1 AND perfil_id = $2", [ag, perfilId, nombre]);
      await q.ejecutar(
        "UPDATE visitas v SET perfil_nombre = $3 FROM leads l WHERE v.agencia_id = $1 AND l.agencia_id = v.agencia_id AND v.lead_id = l.id AND l.perfil_id = $2",
        [ag, perfilId, nombre],
      );
    }
    return { resultado, ag };
  });
  avisarCambio("configuracion", ag);
  if (o?.renombrar) avisarCambio("leads", ag);
  return resultado;
}

/** Las copias de las instrucciones de cada perfil, por id de perfil. */
export async function leerCopiasInstrucciones(): Promise<CopiasInstrucciones> {
  return enAgencia(async ({ q, ag }) => {
    const [fila] = await q.filas<{ instrucciones: unknown }>("SELECT instrucciones FROM ajustes WHERE agencia_id = $1", [ag]);
    const copias = fila?.instrucciones;
    return copias && typeof copias === "object" && !Array.isArray(copias) ? (copias as CopiasInstrucciones) : {};
  });
}

/** Guarda la copia de las instrucciones de un perfil; `null` la quita. */
export async function guardarCopiaInstrucciones(perfilId: string, copia: CopiaInstrucciones | null): Promise<void> {
  if (copia !== null && copia.texto.length > LIMITES.copia) throw new Error("Las instrucciones guardadas no pueden pasar de 12.000 caracteres");
  const ag = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    if (copia === null) {
      await q.ejecutar("UPDATE ajustes SET instrucciones = instrucciones - $1::text WHERE agencia_id = $2", [perfilId, ag]);
    } else {
      await q.ejecutar("UPDATE ajustes SET instrucciones = jsonb_set(instrucciones, ARRAY[$1::text], $2::text::jsonb) WHERE agencia_id = $3", [
        perfilId,
        json(copia),
        ag,
      ]);
    }
    return ag;
  });
  avisarCambio("configuracion", ag);
}

/** El logo de un perfil como data URL, o null. Va aparte de la configuración: pesa. */
export async function leerLogo(perfilId: string): Promise<string | null> {
  return enAgencia(async ({ q, ag }) => {
    const [fila] = await q.filas<{ logo: string | null }>("SELECT logos ->> $1 AS logo FROM ajustes WHERE agencia_id = $2", [perfilId, ag]);
    return fila?.logo ?? null;
  });
}

/**
 * Guarda el logo de un perfil (`null` lo quita) y apunta su versión en la configuración, para que el
 * navegador no se quede con el de antes. La versión sale del contenido: otro logo, otra versión.
 */
export async function guardarLogo(perfilId: string, dataUrl: string | null): Promise<string | null> {
  const version = dataUrl === null ? null : createHash("sha1").update(dataUrl).digest("hex").slice(0, 12);
  const ag = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    const [fila] = await q.filas<{ configuracion: unknown }>("SELECT configuracion FROM ajustes WHERE agencia_id = $1 FOR UPDATE", [ag]);
    if (dataUrl === null) await q.ejecutar("UPDATE ajustes SET logos = logos - $1::text WHERE agencia_id = $2", [perfilId, ag]);
    else {
      await q.ejecutar("UPDATE ajustes SET logos = jsonb_set(logos, ARRAY[$1::text], to_jsonb($2::text)) WHERE agencia_id = $3", [perfilId, dataUrl, ag]);
    }
    const guardada = normalizarGuardada(fila?.configuracion ?? {});
    const perfil = guardada.perfiles[perfilId];
    if (version) guardada.perfiles[perfilId] = { ...perfil, negocio: { ...perfil?.negocio, logoVersion: version } };
    else if (perfil?.negocio) {
      const { logoVersion: _quitada, ...negocio } = perfil.negocio;
      guardada.perfiles[perfilId] = { ...perfil, negocio };
    }
    guardada.rev += 1;
    await q.ejecutar("UPDATE ajustes SET configuracion = $1::text::jsonb WHERE agencia_id = $2", [json(guardada), ag]);
    return ag;
  });
  avisarCambio("configuracion", ag);
  return version;
}

/** Vuelve a la configuración del preset: borra lo guardado, los logos y las copias de las instrucciones. */
export async function restablecerConfiguracion(): Promise<void> {
  const ag = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    await q.ejecutar("UPDATE ajustes SET configuracion = '{}'::jsonb, logos = '{}'::jsonb, instrucciones = '{}'::jsonb WHERE agencia_id = $1", [ag]);
    return ag;
  });
  avisarCambio("configuracion", ag);
}

/** Cuántos leads son de ejemplo y cuántos de verdad. */
export async function contarEjemplos(): Promise<{ ejemplo: number; reales: number }> {
  return enAgencia(async ({ q, ag }) => {
    const [fila] = await q.filas<{ ejemplo: number; reales: number }>(
      `SELECT count(*) FILTER (WHERE ejemplo OR origen = 'prueba') AS ejemplo,
         count(*) FILTER (WHERE NOT (ejemplo OR origen = 'prueba')) AS reales FROM leads WHERE agencia_id = $1`,
      [ag],
    );
    return { ejemplo: Number(fila?.ejemplo ?? 0), reales: Number(fila?.reales ?? 0) };
  });
}

/** Si ya ha escrito algún cliente de verdad: los ejemplos y las pruebas no cuentan. */
export async function hayMensajeRealDeCliente(): Promise<boolean> {
  return enAgencia(async ({ q, ag }) => {
    const [fila] = await q.filas<{ hay: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM mensajes m JOIN leads l ON l.agencia_id = m.agencia_id AND l.id = m.lead_id
         WHERE m.agencia_id = $1 AND m.de = 'cliente' AND NOT l.ejemplo AND l.origen <> 'prueba') AS hay`,
      [ag],
    );
    return fila?.hay === true;
  });
}

/** Todo lo que se guarda de un cliente, para dárselo si lo pide (RGPD). null si no existe. */
export async function datosDeCliente(leadId: string): Promise<DatosDeCliente | null> {
  const cliente = await leerLead(leadId);
  if (!cliente) return null;
  const citas = await enAgencia(({ q, ag }) =>
    q.filas<FilaVisita>("SELECT * FROM visitas WHERE agencia_id = $1 AND lead_id = $2 ORDER BY hueco_id", [ag, leadId]),
  );
  return {
    formato: "crm-whatsapp/cliente@1",
    exportadoEn: new Date().toISOString(),
    negocio: cliente.perfilNombre,
    cliente,
    citas: citas.map(aReserva),
  };
}

/** Mensajes de clientes de ESTA agencia desde `desde`, con su número: para ver si un texto llega desde muchos móviles. */
export async function mensajesDeClientesDesde(desde: number): Promise<{ telefono: string; texto: string; ts: number }[]> {
  return enAgencia(async ({ q, ag }) => {
    const lista = await q.filas<{ telefono: string; texto: string; ts: number }>(
      `SELECT l.telefono AS telefono, m.texto AS texto, m.ts AS ts FROM mensajes m
       JOIN leads l ON l.agencia_id = m.agencia_id AND l.id = m.lead_id
       WHERE m.agencia_id = $1 AND m.de = 'cliente' AND m.ts >= $2 ORDER BY m.orden`,
      [ag, desde],
    );
    return lista.map((m) => ({ ...m, ts: Number(m.ts) }));
  });
}

export async function contarLeads(): Promise<number> {
  return enAgencia(async ({ q, ag }) => {
    const [fila] = await q.filas<{ total: number }>("SELECT COUNT(*) AS total FROM leads WHERE agencia_id = $1", [ag]);
    return Number(fila.total);
  });
}

/** Devuelve false si esa obra no existe. La tabla se queda, aunque el panel de la v1.0 ya no la usa. */
export async function editarProyecto(id: string, cambios: CambiosProyecto): Promise<boolean> {
  const { cambiada, ag } = await enAgencia(async ({ q, ag }) => {
    const asignaciones: string[] = [];
    const valores: unknown[] = [ag, id];
    if (cambios.estado !== undefined) {
      valores.push(cambios.estado);
      asignaciones.push(`estado = $${valores.length}`);
    }
    if (cambios.avance !== undefined) {
      valores.push(cambios.avance);
      asignaciones.push(`avance = $${valores.length}`);
    }
    if (cambios.leadId !== undefined) {
      valores.push(cambios.leadId);
      asignaciones.push(`lead_id = $${valores.length}`);
    }
    if (!asignaciones.length) return { cambiada: (await q.filas("SELECT id FROM proyectos WHERE agencia_id = $1 AND id = $2", [ag, id])).length > 0, ag, sinCambios: true };
    return {
      cambiada: (await q.ejecutar(`UPDATE proyectos SET ${asignaciones.join(", ")} WHERE agencia_id = $1 AND id = $2`, valores)) > 0,
      ag,
    };
  });
  if (cambiada && (cambios.estado !== undefined || cambios.avance !== undefined || cambios.leadId !== undefined)) avisarCambio("leads", ag);
  return cambiada;
}

// ---- Escritura ----


async function insertarMensaje(c: Consultas, ag: string, leadId: string, m: Mensaje): Promise<boolean> {
  const nuevas = await c.ejecutar(
    `INSERT INTO mensajes (agencia_id, lead_id, id, de, texto, ts, plantilla, audio, manual, entrega, fallo, plantilla_nombre)
     VALUES ($12, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT DO NOTHING`,
    [leadId, m.id, m.de, m.texto, m.ts, !!m.plantilla, !!m.audio, !!m.manual, m.entrega ?? null, m.fallo ?? null, m.nombrePlantilla ?? null, ag],
  );
  return nuevas > 0;
}

async function insertarNota(c: Consultas, ag: string, leadId: string, n: Nota): Promise<void> {
  await c.ejecutar("INSERT INTO notas (agencia_id, id, lead_id, texto, ts) VALUES ($5, $1, $2, $3, $4) ON CONFLICT DO NOTHING", [n.id, leadId, n.texto, n.ts, ag]);
}

async function insertarTarea(c: Consultas, ag: string, leadId: string, t: Tarea): Promise<void> {
  await c.ejecutar(
    "INSERT INTO tareas (agencia_id, id, lead_id, texto, vence, hecha, ts) VALUES ($7, $1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING",
    [t.id, leadId, t.texto, t.vence ?? null, t.hecha, t.ts, ag],
  );
}

async function insertarLead(c: Consultas, ag: string, lead: Lead): Promise<void> {
  const nuevo = await c.ejecutar(
    `INSERT INTO leads (agencia_id, id, telefono, perfil_id, perfil_nombre, nombre, email, zona, origen, estado, datos,
       huecos_ofrecidos, motivo_persona, motivo_spam, ms_primer_whatsapp, creado_en, actualizado_en, cambio_estado_en,
       presupuesto, cobrado, etiquetas, ejemplo, silenciado_en, fuente, ms_primera_respuesta, cierre, cierre_en,
       motivo_cierre, vuelta_vista_en)
     VALUES ($29, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text::jsonb, $11::text::jsonb, $12, $13, $14, $15, $16, $17, $18, $19,
       $20::text::jsonb, $21, $22, $23::text::jsonb, $24, $25, $26, $27, $28)
     ON CONFLICT DO NOTHING`,
    [
      lead.id,
      lead.telefono,
      lead.perfilId,
      lead.perfilNombre,
      lead.nombre,
      lead.email ?? null,
      lead.zona ?? null,
      lead.origen,
      lead.estado,
      json(lead.datos),
      json(lead.huecosOfrecidos),
      lead.motivoPersona ?? null,
      lead.motivoSpam ?? null,
      lead.msPrimerWhatsApp ?? null,
      lead.creadoEn,
      lead.actualizadoEn,
      lead.cambioEstadoEn,
      lead.presupuesto ?? null,
      lead.cobrado ?? null,
      json(lead.etiquetas ?? []),
      lead.ejemplo === true,
      lead.silenciadoEn ?? null,
      lead.fuente ? json(lead.fuente) : null,
      lead.msPrimeraRespuesta ?? null,
      lead.cierre ?? null,
      lead.cierreEn ?? null,
      lead.motivoCierre ?? null,
      lead.vueltaVistaEn ?? null,
      ag,
    ],
  );
  if (!nuevo) return;
  for (const m of lead.mensajes) await insertarMensaje(c, ag, lead.id, m);
  for (const n of lead.notas ?? []) await insertarNota(c, ag, lead.id, n);
  for (const t of lead.tareas ?? []) await insertarTarea(c, ag, lead.id, t);
  for (const a of lead.actividad ?? []) await registrarActividad(c, ag, lead.id, a.id, a.texto, a.ts);
}

async function insertarVisita(c: Consultas, ag: string, r: Reserva): Promise<void> {
  await c.ejecutar(
    "INSERT INTO visitas (agencia_id, hueco_id, lead_id, texto, nombre, perfil_nombre, prueba) VALUES ($7, $1, $2, $3, $4, $5, $6)",
    [r.huecoId, r.leadId, r.texto, r.nombre, r.perfilNombre, !!r.prueba, ag],
  );
}

/** Una tabla entera de una vez: las filas van como JSON y Postgres las abre con `jsonb_to_recordset`. */
async function insertarFilas(c: Consultas, ag: string, sql: string, lista: object[]): Promise<void> {
  if (lista.length) await c.ejecutar(sql, [json(lista), ag]);
}

/**
 * Los ejemplos, en unas pocas sentencias por tabla y no una por fila: con Supabase cada viaje cuesta.
 * Todos van marcados como ejemplo y sus visitas como prueba. Lo que choque con algo que ya existe
 * (un lead con el mismo id, un hueco ocupado por una visita real) no entra, y los mensajes, notas y
 * demás de un lead que no ha entrado tampoco. Devuelve cuántos leads de ejemplo ha metido.
 */
export async function insertarSemilla(c: Consultas, ag: string, s: SemillaGenerada): Promise<number> {
  const lista = Object.values(s.leads);
  if (!lista.length) return 0;
  const nuevos = await c.filas<{ id: string }>(
    `INSERT INTO leads (agencia_id, id, telefono, perfil_id, perfil_nombre, nombre, email, zona, origen, estado, datos, huecos_ofrecidos,
       motivo_persona, motivo_spam, ms_primer_whatsapp, creado_en, actualizado_en, cambio_estado_en, presupuesto, cobrado,
       etiquetas, ejemplo, silenciado_en, fuente, ms_primera_respuesta, cierre, cierre_en, motivo_cierre, vuelta_vista_en)
     SELECT $2::uuid, id, telefono, perfil_id, perfil_nombre, nombre, email, zona, origen, estado, datos, huecos_ofrecidos,
       motivo_persona, motivo_spam, ms_primer_whatsapp, creado_en, actualizado_en, cambio_estado_en, presupuesto, cobrado,
       etiquetas, true, silenciado_en, fuente, ms_primera_respuesta, cierre, cierre_en, motivo_cierre, vuelta_vista_en
     FROM jsonb_to_recordset($1::text::jsonb) AS x(id text, telefono text, perfil_id text, perfil_nombre text, nombre text,
       email text, zona text, origen text, estado text, datos jsonb, huecos_ofrecidos jsonb, motivo_persona text,
       motivo_spam text, ms_primer_whatsapp integer, creado_en bigint, actualizado_en bigint, cambio_estado_en bigint,
       presupuesto integer, cobrado integer, etiquetas jsonb, silenciado_en bigint, fuente jsonb,
       ms_primera_respuesta integer, cierre text, cierre_en bigint, motivo_cierre text, vuelta_vista_en bigint)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      json(
        lista.map((l) => ({
          id: l.id,
          telefono: l.telefono,
          perfil_id: l.perfilId,
          perfil_nombre: l.perfilNombre,
          nombre: l.nombre,
          email: l.email ?? null,
          zona: l.zona ?? null,
          origen: l.origen,
          estado: l.estado,
          datos: l.datos,
          huecos_ofrecidos: l.huecosOfrecidos,
          motivo_persona: l.motivoPersona ?? null,
          motivo_spam: l.motivoSpam ?? null,
          ms_primer_whatsapp: l.msPrimerWhatsApp ?? null,
          creado_en: l.creadoEn,
          actualizado_en: l.actualizadoEn,
          cambio_estado_en: l.cambioEstadoEn,
          presupuesto: l.presupuesto ?? null,
          cobrado: l.cobrado ?? null,
          etiquetas: l.etiquetas ?? [],
          silenciado_en: l.silenciadoEn ?? null,
          fuente: l.fuente ?? null,
          ms_primera_respuesta: l.msPrimeraRespuesta ?? null,
          cierre: l.cierre ?? null,
          cierre_en: l.cierreEn ?? null,
          motivo_cierre: l.motivoCierre ?? null,
          vuelta_vista_en: l.vueltaVistaEn ?? null,
        })),
      ),
      ag,
    ],
  );
  const ids = new Set(nuevos.map((f) => f.id));
  const entran = lista.filter((l) => ids.has(l.id));

  // `n` es el orden de la conversación: la identidad `orden` se reparte en ese orden.
  let n = 0;
  await insertarFilas(
    c,
    ag,
    `INSERT INTO mensajes (agencia_id, lead_id, id, de, texto, ts, plantilla, audio, manual, entrega, fallo, plantilla_nombre)
     SELECT $2::uuid, lead_id, id, de, texto, ts, plantilla, audio, manual, entrega, fallo, plantilla_nombre
     FROM jsonb_to_recordset($1::text::jsonb) AS x(lead_id text, id text, de text, texto text, ts bigint, plantilla boolean,
       audio boolean, manual boolean, entrega text, fallo text, plantilla_nombre text, n integer)
     ORDER BY n
     ON CONFLICT DO NOTHING`,
    entran.flatMap((l) =>
      l.mensajes.map((m) => ({
        lead_id: l.id,
        id: m.id,
        de: m.de,
        texto: m.texto,
        ts: m.ts,
        plantilla: !!m.plantilla,
        audio: !!m.audio,
        manual: !!m.manual,
        entrega: m.entrega ?? null,
        fallo: m.fallo ?? null,
        plantilla_nombre: m.nombrePlantilla ?? null,
        n: n++,
      })),
    ),
  );
  await insertarFilas(
    c,
    ag,
    `INSERT INTO notas (agencia_id, id, lead_id, texto, ts)
     SELECT $2::uuid, id, lead_id, texto, ts FROM jsonb_to_recordset($1::text::jsonb) AS x(id text, lead_id text, texto text, ts bigint)
     ON CONFLICT DO NOTHING`,
    entran.flatMap((l) => (l.notas ?? []).map((x) => ({ id: x.id, lead_id: l.id, texto: x.texto, ts: x.ts }))),
  );
  await insertarFilas(
    c,
    ag,
    `INSERT INTO tareas (agencia_id, id, lead_id, texto, vence, hecha, ts)
     SELECT $2::uuid, id, lead_id, texto, vence, hecha, ts
     FROM jsonb_to_recordset($1::text::jsonb) AS x(id text, lead_id text, texto text, vence text, hecha boolean, ts bigint)
     ON CONFLICT DO NOTHING`,
    entran.flatMap((l) =>
      (l.tareas ?? []).map((t) => ({ id: t.id, lead_id: l.id, texto: t.texto, vence: t.vence ?? null, hecha: t.hecha, ts: t.ts })),
    ),
  );
  await insertarFilas(
    c,
    ag,
    `INSERT INTO actividad (agencia_id, id, lead_id, texto, ts)
     SELECT $2::uuid, id, lead_id, texto, ts FROM jsonb_to_recordset($1::text::jsonb) AS x(id text, lead_id text, texto text, ts bigint)
     ON CONFLICT DO NOTHING`,
    entran.flatMap((l) => (l.actividad ?? []).map((a) => ({ id: a.id, lead_id: l.id, texto: a.texto, ts: a.ts }))),
  );
  await insertarFilas(
    c,
    ag,
    `INSERT INTO visitas (agencia_id, hueco_id, lead_id, texto, nombre, perfil_nombre, prueba)
     SELECT $2::uuid, hueco_id, lead_id, texto, nombre, perfil_nombre, true
     FROM jsonb_to_recordset($1::text::jsonb) AS x(hueco_id text, lead_id text, texto text, nombre text, perfil_nombre text)
     ON CONFLICT DO NOTHING`,
    s.reservas
      .filter((r) => ids.has(r.leadId))
      .map((r) => ({ hueco_id: r.huecoId, lead_id: r.leadId, texto: r.texto, nombre: r.nombre, perfil_nombre: r.perfilNombre })),
  );
  return entran.length;
}

/** Lo que cambia el equipo desde la ficha. Solo toca lo que trae: lo demás queda como lo dejó el asistente. */
async function editarFicha(c: Consultas, ag: string, leadId: string, cambios: CambiosFicha): Promise<void> {
  if (cambios.nombre !== undefined) {
    await c.ejecutar("UPDATE leads SET nombre = $1 WHERE agencia_id = $3 AND id = $2", [cambios.nombre, leadId, ag]);
    // La agenda guarda el nombre junto a la visita.
    await c.ejecutar("UPDATE visitas SET nombre = $1 WHERE agencia_id = $3 AND lead_id = $2", [cambios.nombre, leadId, ag]);
  }
  if (cambios.email !== undefined) await c.ejecutar("UPDATE leads SET email = $1 WHERE agencia_id = $3 AND id = $2", [cambios.email, leadId, ag]);
  if (cambios.zona !== undefined) await c.ejecutar("UPDATE leads SET zona = $1 WHERE agencia_id = $3 AND id = $2", [cambios.zona, leadId, ag]);
  if (cambios.presupuesto !== undefined) await c.ejecutar("UPDATE leads SET presupuesto = $1 WHERE agencia_id = $3 AND id = $2", [cambios.presupuesto, leadId, ag]);
  if (cambios.cobrado !== undefined) await c.ejecutar("UPDATE leads SET cobrado = $1 WHERE agencia_id = $3 AND id = $2", [cambios.cobrado, leadId, ag]);
  if (cambios.etiquetas !== undefined) await c.ejecutar("UPDATE leads SET etiquetas = $1::text::jsonb WHERE agencia_id = $3 AND id = $2", [json(cambios.etiquetas), leadId, ag]);
  for (const [campo, valor] of Object.entries(cambios.datos ?? {})) {
    if (valor === null) await c.ejecutar("UPDATE leads SET datos = datos - $1::text WHERE agencia_id = $3 AND id = $2", [campo, leadId, ag]);
    else await c.ejecutar("UPDATE leads SET datos = datos || jsonb_build_object($1::text, $2::text) WHERE agencia_id = $4 AND id = $3", [campo, valor, leadId, ag]);
  }
}

/** La línea de tiempo de la ficha. Con id fijo cuando viene del asistente: repetir un lote no la duplica. */
async function registrarActividad(c: Consultas, ag: string, leadId: string, id: string, texto: string, ts: number): Promise<void> {
  await c.ejecutar("INSERT INTO actividad (agencia_id, id, lead_id, texto, ts) VALUES ($5, $1, $2, $3, $4) ON CONFLICT DO NOTHING", [id, leadId, texto, ts, ag]);
}

async function visitaActual(c: Consultas, ag: string, leadId: string): Promise<string | undefined> {
  const [fila] = await c.filas<{ texto: string }>("SELECT texto FROM visitas WHERE agencia_id = $1 AND lead_id = $2", [ag, leadId]);
  return fila?.texto;
}


/** Qué ha cambiado en la ficha, en palabras: «Ficha editada: presupuesto, etiquetas». */
function textoFicha(cambios: CambiosFicha): string {
  const campos = [
    cambios.nombre !== undefined && "nombre",
    cambios.email !== undefined && "email",
    cambios.zona !== undefined && "zona",
    cambios.presupuesto !== undefined && "presupuesto",
    cambios.cobrado !== undefined && "cobrado",
    cambios.etiquetas !== undefined && "etiquetas",
    ...Object.keys(cambios.datos ?? {}),
  ].filter((campo): campo is string => typeof campo === "string");
  return `Ficha editada: ${campos.join(", ")}`;
}

function textoEstado(estado: EstadoLead, motivo?: string): string {
  const base = estado === "persona" ? "Pasado a persona" : estado === "spam" ? "Marcado como spam" : `Estado: ${NOMBRE_ETAPA[estado]}`;
  return motivo ? `${base}: ${motivo}` : base;
}

/** El motivo cuando el dueño pasa un lead a sí mismo o lo marca como publicidad sin decir por qué. */
const MOTIVO_PERSONA_PANEL = "Lo llevas tú desde el panel";
const MOTIVO_SPAM_PANEL = "Lo has marcado tú como publicidad";


/** A dónde vuelve un lead que sale de «persona» o de spam: a su cita, a su conversación o a nuevo. Siempre dentro de su agencia. */
const ETAPA_DE_VUELTA = `CASE
  WHEN EXISTS (SELECT 1 FROM visitas v WHERE v.agencia_id = leads.agencia_id AND v.lead_id = leads.id) THEN 'visita'
  WHEN EXISTS (SELECT 1 FROM mensajes m WHERE m.agencia_id = leads.agencia_id AND m.lead_id = leads.id AND m.de = 'cliente') THEN 'conversacion'
  ELSE 'nuevo' END`;

/** Lo mismo que la mutación `cancelar`, pero solo si tiene cita. Devuelve si la había. */
async function anularVisita(c: Consultas, ag: string, leadId: string, ts: number): Promise<boolean> {
  const anterior = await visitaActual(c, ag, leadId);
  if (!anterior) return false;
  await c.ejecutar("DELETE FROM visitas WHERE agencia_id = $2 AND lead_id = $1", [leadId, ag]);
  await c.ejecutar("UPDATE leads SET actualizado_en = $1 WHERE agencia_id = $3 AND id = $2", [ts, leadId, ag]);
  await registrarActividad(c, ag, leadId, `anulada-${leadId}-${ts}`, `Visita anulada: ${anterior}`, ts);
  return true;
}

type MutacionCierre = Extract<Mutacion, { t: "cierre" }>;
type MutacionEtapa = Extract<Mutacion, { t: "etapa" }>;

/** El cierre lo decide el dueño. Un lead marcado como publicidad no se cierra. */
async function aplicarCierre(c: Consultas, ag: string, m: MutacionCierre): Promise<void> {
  const { leadId, ts } = m;
  if (m.accion === "si" || m.accion === "no") {
    let cerrado: number;
    if (m.accion === "si") {
      const valores: unknown[] = [m.importe, ts, leadId, ag];
      // `cobrado` solo se toca si viene: null lo borra; sin él, se queda como estaba.
      if (m.cobrado !== undefined) valores.push(m.cobrado);
      cerrado = await c.ejecutar(
        `UPDATE leads SET presupuesto = $1, cierre = 'si', cierre_en = $2, motivo_cierre = NULL, vuelta_vista_en = NULL
           ${m.cobrado !== undefined ? ", cobrado = $5" : ""}
         WHERE agencia_id = $4 AND id = $3 AND estado <> 'spam'`,
        valores,
      );
      if (cerrado > 0) {
        await registrarActividad(c, ag, leadId, `cierre-${leadId}-${ts}`, `Ha dicho que sí · ${formatoImporte(m.importe, m.moneda ?? "EUR")}`, ts);
      }
    } else {
      cerrado = await c.ejecutar(
        `UPDATE leads SET cierre = 'no', motivo_cierre = $1, cierre_en = $2, vuelta_vista_en = NULL
         WHERE agencia_id = $4 AND id = $3 AND estado <> 'spam'`,
        [m.motivo, ts, leadId, ag],
      );
      if (cerrado > 0) {
        await registrarActividad(c, ag, leadId, `cierre-${leadId}-${ts}`, `No sigue · ${m.motivo}`, ts);
        // Como cuando el asistente anula: la cita se va y, si estaba en «visita», vuelve a la conversación.
        if (m.anularCita && (await anularVisita(c, ag, leadId, ts))) {
          const vuelta = await c.ejecutar(
            "UPDATE leads SET estado = 'conversacion', actualizado_en = $1, cambio_estado_en = $1 WHERE agencia_id = $3 AND id = $2 AND estado = 'visita'",
            [ts, leadId, ag],
          );
          if (vuelta > 0) await registrarActividad(c, ag, leadId, `estado-${leadId}-${ts}`, textoEstado("conversacion"), ts);
        }
      }
    }
    if (cerrado > 0 && m.nota) {
      const nota: Nota = { id: `cierre-${leadId}-${ts}`, texto: m.nota, ts };
      await insertarNota(c, ag, leadId, nota);
      await registrarActividad(c, ag, leadId, `nota-${nota.id}`, `Nota interna: ${recortar(nota.texto, 60)}`, ts);
    }
  } else if (m.accion === "reabrir") {
    // La cita que se anuló al cerrar no vuelve: el hueco puede tenerlo ya otro.
    const reabierto = await c.ejecutar(
      "UPDATE leads SET cierre = NULL, cierre_en = NULL, motivo_cierre = NULL, vuelta_vista_en = NULL WHERE agencia_id = $2 AND id = $1 AND cierre IS NOT NULL",
      [leadId, ag],
    );
    if (reabierto > 0) await registrarActividad(c, ag, leadId, `reabierto-${leadId}-${ts}`, "Reabierto", ts);
  } else {
    await c.ejecutar("UPDATE leads SET vuelta_vista_en = $1 WHERE agencia_id = $3 AND id = $2 AND cierre IS NOT NULL", [ts, leadId, ag]);
  }
}

/** Lo que el dueño cambia de etapa a mano. Una transición que no toca no cambia nada ni deja línea. */
async function aplicarEtapa(c: Consultas, ag: string, m: MutacionEtapa): Promise<void> {
  const { leadId, ts } = m;
  if (m.a === "persona") {
    const motivo = m.motivo || null;
    const cambio = await c.ejecutar(
      `UPDATE leads SET estado = 'persona', motivo_persona = COALESCE($1, '${MOTIVO_PERSONA_PANEL}'), actualizado_en = $2, cambio_estado_en = $2
       WHERE agencia_id = $4 AND id = $3 AND estado IN ('nuevo', 'conversacion', 'visita')`,
      [motivo, ts, leadId, ag],
    );
    if (cambio > 0) await registrarActividad(c, ag, leadId, `estado-${leadId}-${ts}`, textoEstado("persona", motivo ?? MOTIVO_PERSONA_PANEL), ts);
  } else if (m.a === "asistente") {
    // El único camino para salir de «persona»: la mutación `estado` del asistente no puede.
    const cambio = await c.ejecutar(
      `UPDATE leads SET estado = ${ETAPA_DE_VUELTA}, motivo_persona = NULL, actualizado_en = $1, cambio_estado_en = $1
       WHERE agencia_id = $3 AND id = $2 AND estado = 'persona'`,
      [ts, leadId, ag],
    );
    if (cambio > 0) await registrarActividad(c, ag, leadId, `etapa-${leadId}-${ts}`, "Devuelto a tu asistente", ts);
  } else if (m.a === "spam") {
    const motivo = m.motivo || null;
    const cambio = await c.ejecutar(
      `UPDATE leads SET estado = 'spam', motivo_spam = COALESCE($1, '${MOTIVO_SPAM_PANEL}'), actualizado_en = $2, cambio_estado_en = $2
       WHERE agencia_id = $4 AND id = $3 AND estado IN ('nuevo', 'conversacion', 'visita', 'persona')`,
      [motivo, ts, leadId, ag],
    );
    if (cambio > 0) {
      await registrarActividad(c, ag, leadId, `estado-${leadId}-${ts}`, textoEstado("spam", motivo ?? MOTIVO_SPAM_PANEL), ts);
      if (m.anularCita) await anularVisita(c, ag, leadId, ts);
    }
  } else {
    const cambio = await c.ejecutar(
      `UPDATE leads SET estado = ${ETAPA_DE_VUELTA}, actualizado_en = $1, cambio_estado_en = $1 WHERE agencia_id = $3 AND id = $2 AND estado = 'spam'`,
      [ts, leadId, ag],
    );
    if (cambio > 0) await registrarActividad(c, ag, leadId, `etapa-${leadId}-${ts}`, "No es publicidad", ts);
  }
}

/** Borra un cliente y todo lo suyo (RGPD), SOLO el de esta agencia. Hijos primero, por si un esquema futuro no los borra en cascada. */
async function borrarLead(c: Consultas, ag: string, leadId: string): Promise<boolean> {
  for (const tabla of ["mensajes", "notas", "tareas", "actividad", "visitas"]) {
    await c.ejecutar(`DELETE FROM ${tabla} WHERE agencia_id = $1 AND lead_id = $2`, [ag, leadId]);
  }
  return (await c.ejecutar("DELETE FROM leads WHERE agencia_id = $1 AND id = $2", [ag, leadId])) > 0;
}

/**
 * `bloqueados` son los leads de este lote que ya se han encontrado y bloqueado: siguen así hasta el
 * final, así que no hace falta volver a pedirlo en cada cambio. Lo que cambia el panel y lo que
 * guarda el asistente a la vez no se pisan. `borrados`, los que este lote ya ha borrado: lo que
 * venga después para ellos no se aplica.
 */
interface EstadoLote {
  bloqueados: Set<string>;
  borrados: Set<string>;
}

async function aplicar(c: Consultas, ag: string, m: Mutacion, lote: EstadoLote): Promise<void> {
  if (m.t === "lead") {
    if (lote.borrados.has(m.lead.id)) return;
    // Volver a rellenar el formulario empieza de cero (es un consentimiento nuevo). Un mensaje de WhatsApp
    // o un cliente añadido a mano no pisan lo que haya.
    if (m.lead.origen === "formulario") await c.ejecutar("DELETE FROM leads WHERE agencia_id = $1 AND id = $2", [ag, m.lead.id]);
    await insertarLead(c, ag, m.lead);
    return;
  }

  const leadId = m.t === "reserva" ? m.reserva.leadId : m.leadId;
  if (lote.borrados.has(leadId)) return;
  if (!lote.bloqueados.has(leadId)) {
    const [lead] = await c.filas("SELECT id FROM leads WHERE agencia_id = $1 AND id = $2 FOR UPDATE", [ag, leadId]);
    // Lo que llegue tarde tras un reinicio ya no tiene a quién aplicarse.
    if (!lead) return;
    lote.bloqueados.add(leadId);
  }

  if (m.t === "mensaje") {
    if (await insertarMensaje(c, ag, leadId, m.mensaje)) {
      await c.ejecutar("UPDATE leads SET actualizado_en = $1 WHERE agencia_id = $3 AND id = $2", [m.mensaje.ts, leadId, ag]);
    }
  } else if (m.t === "dato") {
    await c.ejecutar(
      "UPDATE leads SET datos = datos || jsonb_build_object($1::text, $2::text), actualizado_en = $3 WHERE agencia_id = $5 AND id = $4",
      [m.campo, m.valor, m.ts, leadId, ag],
    );
  } else if (m.t === "huecos") {
    await c.ejecutar("UPDATE leads SET huecos_ofrecidos = $1::text::jsonb WHERE agencia_id = $3 AND id = $2", [json(m.huecos), leadId, ag]);
  } else if (m.t === "ficha") {
    await editarFicha(c, ag, leadId, m.cambios);
    await registrarActividad(c, ag, leadId, crypto.randomUUID(), textoFicha(m.cambios), Date.now());
  } else if (m.t === "cancelar") {
    const anterior = await visitaActual(c, ag, leadId);
    await c.ejecutar("DELETE FROM visitas WHERE agencia_id = $2 AND lead_id = $1", [leadId, ag]);
    await c.ejecutar("UPDATE leads SET actualizado_en = $1 WHERE agencia_id = $3 AND id = $2", [m.ts, leadId, ag]);
    if (anterior) await registrarActividad(c, ag, leadId, `anulada-${leadId}-${m.ts}`, `Visita anulada: ${anterior}`, m.ts);
  } else if (m.t === "estado") {
    // Cada motivo va a su columna: el de spam y el de pasar a persona no se pisan. Pasar a persona
    // es definitivo: una respuesta del asistente que ya estaba en curso no lo saca de ahí.
    const columna = m.estado === "spam" ? "motivo_spam" : "motivo_persona";
    const cambio = await c.ejecutar(
      `UPDATE leads SET estado = $1, ${columna} = COALESCE($2, ${columna}), actualizado_en = $3, cambio_estado_en = $3
       WHERE agencia_id = $5 AND id = $4 AND estado <> $1 AND estado <> 'persona'`,
      [m.estado, m.motivo ?? null, m.ts, leadId, ag],
    );
    if (cambio > 0) await registrarActividad(c, ag, leadId, `estado-${leadId}-${m.ts}`, textoEstado(m.estado, m.motivo), m.ts);
  } else if (m.t === "nota") {
    await insertarNota(c, ag, leadId, m.nota);
    await registrarActividad(c, ag, leadId, `nota-${m.nota.id}`, `Nota interna: ${recortar(m.nota.texto, 60)}`, m.nota.ts);
  } else if (m.t === "tarea") {
    await insertarTarea(c, ag, leadId, m.tarea);
    await registrarActividad(c, ag, leadId, `tarea-${m.tarea.id}`, `Tarea añadida: ${m.tarea.texto}`, m.tarea.ts);
  } else if (m.t === "tareaCambio") {
    // Siempre por agencia y lead_id: una tarea de otro lead o de otra agencia no se toca aunque llegue el id.
    if (m.borrar) {
      const borradas = await c.ejecutar("DELETE FROM tareas WHERE agencia_id = $3 AND id = $1 AND lead_id = $2", [m.tareaId, leadId, ag]);
      if (borradas > 0) await registrarActividad(c, ag, leadId, crypto.randomUUID(), "Tarea borrada", Date.now());
    } else if (m.hecha !== undefined) {
      const cambiadas = await c.ejecutar("UPDATE tareas SET hecha = $1 WHERE agencia_id = $4 AND id = $2 AND lead_id = $3", [m.hecha, m.tareaId, leadId, ag]);
      if (cambiadas > 0) await registrarActividad(c, ag, leadId, crypto.randomUUID(), m.hecha ? "Tarea hecha" : "Tarea reabierta", Date.now());
    }
  } else if (m.t === "reserva") {
    const anterior = await visitaActual(c, ag, leadId);
    await c.ejecutar("DELETE FROM visitas WHERE agencia_id = $2 AND lead_id = $1", [leadId, ag]);
    await insertarVisita(c, ag, m.reserva);
    await c.ejecutar("UPDATE leads SET actualizado_en = $1 WHERE agencia_id = $3 AND id = $2", [m.ts, leadId, ag]);
    const nueva = m.reserva.texto;
    if (anterior !== nueva) {
      const texto = anterior ? `Visita cambiada: de ${anterior} a ${nueva}` : `Visita reservada: ${nueva}`;
      await registrarActividad(c, ag, leadId, `reserva-${leadId}-${m.ts}`, texto, m.ts);
    }
  } else if (m.t === "silencio") {
    // Se puede volver a silenciar después de levantarlo: cada vez es una línea nueva.
    const cambio = await c.ejecutar(
      "UPDATE leads SET silenciado_en = COALESCE(silenciado_en, $1), actualizado_en = $1 WHERE agencia_id = $3 AND id = $2 AND silenciado_en IS NULL",
      [m.ts, leadId, ag],
    );
    if (cambio > 0) await registrarActividad(c, ag, leadId, `silencio-${leadId}-${m.ts}`, "Ha pedido que no le escribamos", m.ts);
  } else if (m.t === "permitir") {
    const cambio = await c.ejecutar(
      "UPDATE leads SET silenciado_en = NULL, actualizado_en = $1 WHERE agencia_id = $3 AND id = $2 AND silenciado_en IS NOT NULL",
      [m.ts, leadId, ag],
    );
    if (cambio > 0) {
      const texto = m.por === "cliente" ? "Ha vuelto a escribir: se le puede contestar" : "Se le puede volver a escribir: lo has decidido tú";
      await registrarActividad(c, ag, leadId, `permitir-${leadId}-${m.ts}`, texto, m.ts);
    }
  } else if (m.t === "cierre") {
    await aplicarCierre(c, ag, m);
  } else if (m.t === "etapa") {
    await aplicarEtapa(c, ag, m);
  } else if (m.t === "borrar") {
    if (await borrarLead(c, ag, leadId)) lote.borrados.add(leadId);
    lote.bloqueados.delete(leadId);
  } else if (m.t === "actividad") {
    await registrarActividad(c, ag, leadId, m.id, m.texto, m.ts);
  } else if (m.t === "respuesta") {
    await c.ejecutar("UPDATE leads SET ms_primera_respuesta = $1 WHERE agencia_id = $3 AND id = $2 AND ms_primera_respuesta IS NULL", [m.ms, leadId, ag]);
  }
}

/** Aplica los cambios juntos o ninguno. Es idempotente: repetir un lote no duplica nada. */
export async function guardarMutaciones(mutaciones: Mutacion[]): Promise<void> {
  const lote: EstadoLote = { bloqueados: new Set(), borrados: new Set() };
  const ag = await enAgencia(async ({ q, ag }) => {
    for (const m of mutaciones) await aplicar(q, ag, m, lote);
    return ag;
  });
  // Sin nombre ni teléfono: de ese cliente no queda nada, tampoco en el registro.
  for (let i = 0; i < lote.borrados.size; i++) log("Cliente borrado a petición");
  if (mutaciones.length) avisarCambio("leads", ag);
}

/** Lo que Meta dice de cada mensaje enviado. Solo avanza: un «entregado» que llega tras «leído» no cuenta. */
const RANGO_ENTREGA: Record<EstadoEntrega, number> = { enviado: 1, entregado: 2, leido: 3, fallido: 4 };
const rangoSql = (columna: string) =>
  `CASE ${columna} WHEN 'enviado' THEN 1 WHEN 'entregado' THEN 2 WHEN 'leido' THEN 3 WHEN 'fallido' THEN 4 ELSE 0 END`;

/** Devuelve cuántos mensajes han cambiado. Un id que no es de un mensaje nuestro (o de otra agencia) no hace nada. */
export async function actualizarEntregas(cambios: CambioEntrega[]): Promise<number> {
  // Del mismo mensaje en un lote, solo el estado más avanzado: un UPDATE … FROM aplica uno cualquiera.
  const porMensaje = new Map<string, CambioEntrega>();
  for (const cambio of cambios) {
    if (typeof cambio.wamid !== "string" || !Object.hasOwn(RANGO_ENTREGA, cambio.estado)) continue;
    const antes = porMensaje.get(cambio.wamid);
    if (!antes || RANGO_ENTREGA[cambio.estado] >= RANGO_ENTREGA[antes.estado]) porMensaje.set(cambio.wamid, cambio);
  }
  if (!porMensaje.size) return 0;
  const { cambiados, ag } = await enAgencia(async ({ q, ag }) => ({
    ag,
    cambiados: await q.ejecutar(
      `UPDATE mensajes m SET entrega = x.estado, fallo = x.fallo
       FROM jsonb_to_recordset($1::text::jsonb) AS x(wamid text, estado text, fallo text)
       WHERE m.agencia_id = $2 AND m.id = x.wamid AND m.de = 'agente' AND (m.entrega IS NULL OR ${rangoSql("m.entrega")} < ${rangoSql("x.estado")})`,
      [
        json(
          [...porMensaje.values()].map((c) => ({
            wamid: c.wamid,
            estado: c.estado,
            fallo: c.estado === "fallido" ? (c.fallo ?? null) : null,
          })),
        ),
        ag,
      ],
    ),
  }));
  if (cambiados > 0) avisarCambio("leads", ag);
  return cambiados;
}

/** Devuelve false si ese mensaje de Meta ya se había recibido antes (en esta agencia). */
export async function registrarMensaje(wamid: string): Promise<boolean> {
  return enAgencia(async ({ q, ag }) => (await q.ejecutar("INSERT INTO mensajes_procesados (agencia_id, wamid) VALUES ($2, $1) ON CONFLICT DO NOTHING", [wamid, ag])) > 0);
}

export async function guardarAjustes(ajustes: Ajustes): Promise<void> {
  const ag = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    await q.ejecutar("UPDATE ajustes SET leads_prueba = $1 WHERE agencia_id = $2", [ajustes.leadsPrueba, ag]);
    return ag;
  });
  avisarCambio("leads", ag);
}

/** Lo que son ejemplos: los marcados así y los de prueba de versiones anteriores. Sus hijos van en cascada. */
const BORRAR_EJEMPLOS = "DELETE FROM leads WHERE agencia_id = $1 AND (ejemplo OR origen = 'prueba')";

/**
 * El reinicio (`/api/reset` con `{}`): borra todo LO DE ESTA AGENCIA y vuelve a cargar los ejemplos si el ajuste
 * está activo. Con `{ ejemplos: false }` lo borra todo, también los clientes reales, y no carga ejemplos. La
 * configuración, los logos y las copias de las instrucciones se quedan. Exige el permiso «reiniciar_datos»
 * (solo el propietario) y la confirmación explícita del llamador.
 */
export async function reiniciarBd(o: OpcionesSemilla = opcionesPorDefecto(), opciones?: { ejemplos?: boolean }): Promise<void> {
  const ag = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "reiniciar_datos");
    for (const tabla of ["visitas", "mensajes", "notas", "tareas", "actividad", "proyectos", "leads", "mensajes_procesados"]) {
      await q.ejecutar(`DELETE FROM ${tabla} WHERE agencia_id = $1`, [ag]);
    }
    if (opciones?.ejemplos === false) {
      await q.ejecutar("UPDATE ajustes SET leads_prueba = false, ejemplos_de = NULL WHERE agencia_id = $1", [ag]);
      return ag;
    }
    const [ajustes] = await q.filas<{ leads_prueba: boolean }>("SELECT leads_prueba FROM ajustes WHERE agencia_id = $1", [ag]);
    const conEjemplos = ajustes?.leads_prueba === true;
    if (conEjemplos) await insertarSemilla(q, ag, crearSemilla(o.negocio, new Date(), o));
    await q.ejecutar("UPDATE ajustes SET ejemplos_de = $2 WHERE agencia_id = $1", [ag, conEjemplos ? o.sector : null]);
    return ag;
  });
  avisarCambio("leads", ag);
}

/**
 * Cambia los ejemplos por los de este negocio. Los clientes reales, sus mensajes y sus visitas no se
 * tocan, y los ejemplos no cogen ningún hueco que ya tenga una visita real.
 */
export async function sustituirEjemplos(o: OpcionesSemilla): Promise<{ leads: number }> {
  const { leads, ag } = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    await q.ejecutar(BORRAR_EJEMPLOS, [ag]);
    const reales = await q.filas<{ hueco_id: string }>("SELECT hueco_id FROM visitas WHERE agencia_id = $1", [ag]);
    const ocupados = [...(o.ocupados ?? []), ...reales.map((f) => f.hueco_id)];
    const leads = await insertarSemilla(q, ag, crearSemilla(o.negocio, new Date(), { ...o, ocupados }));
    await q.ejecutar("UPDATE ajustes SET leads_prueba = true, ejemplos_de = $2 WHERE agencia_id = $1", [ag, o.sector]);
    return { leads, ag };
  });
  avisarCambio("leads", ag);
  return { leads };
}

/** Quita los ejemplos y deja solo los clientes reales. */
export async function borrarEjemplos(): Promise<void> {
  const ag = await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    await q.ejecutar(BORRAR_EJEMPLOS, [ag]);
    await q.ejecutar("UPDATE ajustes SET leads_prueba = false, ejemplos_de = NULL WHERE agencia_id = $1", [ag]);
    return ag;
  });
  avisarCambio("leads", ag);
}


// ---- Stock de vehículos y ficha histórica ----
//
// Los costos (precio de adquisición, gastos, precio de venta real) NO están en `vehiculos` ni en
// `vehiculo_eventos`: viven en `vehiculo_costos` y `vehiculo_gastos`, con permisos propios en la base de
// datos (migraciones 0006 y 0007). Aquí tampoco se leen con `SELECT *`: las columnas privadas no se piden
// nunca, y el rol de ejecución ni siquiera tiene permiso sobre ellas.

interface FilaVehiculo {
  id: string;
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
  moneda: Vehiculo["moneda"];
  estado: Vehiculo["estado"];
  ingreso: number;
  notas: string | null;
}

interface FilaEventoVehiculo {
  id: string;
  vehiculo_id: string;
  tipo: EventoVehiculo["tipo"];
  fecha: string;
  km: number | null;
  titulo: string;
  detalle: string | null;
  gravedad: EventoVehiculo["gravedad"];
  ts: number;
}

/** Las columnas públicas de la ficha del vehículo: la lista es explícita para que una columna privada nueva no se cuele. */
const COLUMNAS_VEHICULO = "id, codigo, marca, modelo, version, anio, km, color, patente, chasis, motor, precio, moneda, estado, ingreso, notas";
const COLUMNAS_EVENTO = "id, vehiculo_id, tipo, fecha, km, titulo, detalle, gravedad, ts";

const aVehiculo = (f: FilaVehiculo, costo: number | null = null, gastos: number | null = null): Vehiculo => ({
  ...f,
  ingreso: Number(f.ingreso),
  costo,
  gastos,
  fotos: [],
});

const aEventoVehiculo = (f: FilaEventoVehiculo, monto: number | null = null): EventoVehiculo => ({
  id: f.id,
  vehiculoId: f.vehiculo_id,
  tipo: f.tipo,
  fecha: f.fecha,
  km: f.km,
  titulo: f.titulo,
  detalle: f.detalle,
  gravedad: f.gravedad,
  monto,
  ts: f.ts,
});

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const hoyISO = () => new Date().toISOString().slice(0, 10);

/**
 * El stock con su ficha. `costosVisibles` y `gastosVisibles` dicen si quien pregunta PUEDE ver los costos y los
 * gastos: con `false`, `costo`, `gastos` y `monto` vienen en null porque están ocultos, no porque no existan.
 */
export async function leerVehiculos(): Promise<{
  vehiculos: Vehiculo[];
  eventos: EventoVehiculo[];
  costosVisibles: boolean;
  gastosVisibles: boolean;
}> {
  return enAgencia(async ({ q, ag, ambito }) => {
    const costosVisibles = puede(ambito, "ver_costos");
    const gastosVisibles = puede(ambito, "ver_gastos");
    const [v, e, f, costos, gastos] = await Promise.all([
      q.filas<FilaVehiculo>(`SELECT ${COLUMNAS_VEHICULO} FROM vehiculos WHERE agencia_id = $1 ORDER BY ingreso DESC`, [ag]),
      q.filas<FilaEventoVehiculo>(`SELECT ${COLUMNAS_EVENTO} FROM vehiculo_eventos WHERE agencia_id = $1 ORDER BY fecha DESC, ts DESC`, [ag]),
      q.filas<{ id: string; vehiculo_id: string }>("SELECT id, vehiculo_id FROM vehiculo_fotos WHERE agencia_id = $1 ORDER BY ts", [ag]),
      costosVisibles ? q.filas<{ vehiculo_id: string; costo: number | null; precio_venta_real: number | null }>("SELECT vehiculo_id, costo, precio_venta_real FROM vehiculo_costos WHERE agencia_id = $1", [ag]) : Promise.resolve([]),
      gastosVisibles
        ? q.filas<{ vehiculo_id: string; evento_id: string | null; monto: number }>("SELECT vehiculo_id, evento_id, monto FROM vehiculo_gastos WHERE agencia_id = $1", [ag])
        : Promise.resolve([]),
    ]);
    const costoDe = new Map(costos.map((c) => [c.vehiculo_id, c.costo]));
    const realDe = new Map(costos.map((c) => [c.vehiculo_id, c.precio_venta_real]));
    const gastoDe = new Map<string, number>();
    const montoDeEvento = new Map<string, number>();
    for (const g of gastos) {
      gastoDe.set(g.vehiculo_id, (gastoDe.get(g.vehiculo_id) ?? 0) + Number(g.monto));
      if (g.evento_id) montoDeEvento.set(g.evento_id, Number(g.monto));
    }
    const vehiculos = v.map((x) => ({
      ...aVehiculo(x, costosVisibles ? (costoDe.get(x.id) ?? null) : null, gastosVisibles ? (gastoDe.get(x.id) ?? 0) : null),
      precioVentaReal: costosVisibles ? (realDe.get(x.id) ?? null) : null,
    }));
    const porId = new Map(vehiculos.map((x) => [x.id, x]));
    for (const foto of f) porId.get(foto.vehiculo_id)?.fotos.push(foto.id);
    return { vehiculos, eventos: e.map((x) => aEventoVehiculo(x, gastosVisibles ? (montoDeEvento.get(x.id) ?? null) : null)), costosVisibles, gastosVisibles };
  });
}

/** Da de alta un vehículo con su ID corto y deja el «Ingreso» como primer registro de la ficha. */
export async function crearVehiculo(d: DatosVehiculoNuevo): Promise<string> {
  const id = crypto.randomUUID();
  const codigo = `V-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const ahora = Date.now();
  const ag = await enAgencia(async ({ q, ag }) => {
    await q.ejecutar(
      `INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, version, anio, km, color, patente, chasis, motor, precio, moneda, estado, ingreso, notas)
       VALUES ($16, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'disponible', $14, $15)`,
      [
        id,
        codigo,
        d.marca,
        d.modelo,
        d.version ?? null,
        d.anio ?? null,
        d.km ?? null,
        d.color ?? null,
        d.patente ?? null,
        d.chasis ?? null,
        d.motor ?? null,
        d.precio ?? null,
        d.moneda ?? "ARS",
        ahora,
        d.notas ?? null,
        ag,
      ],
    );
    await q.ejecutar(
      `INSERT INTO vehiculo_eventos (agencia_id, id, vehiculo_id, tipo, fecha, km, titulo, ts) VALUES ($5, $1, $2, 'ingreso', $3, $4, 'Ingreso al stock', $6)`,
      [crypto.randomUUID(), id, hoyISO(), d.km ?? null, ag, ahora],
    );
    return ag;
  });
  avisarCambio("leads", ag);
  return id;
}

/** Las columnas de `vehiculos` que se pueden editar, y nada más: ningún nombre de columna viene del cliente. */
const COLUMNAS_EDITABLES = {
  precio: "precio",
  moneda: "moneda",
  km: "km",
  notas: "notas",
  patente: "patente",
  chasis: "chasis",
  motor: "motor",
  ingreso: "ingreso",
} as const;

const PROPIEDADES: string[] = ["propio", "consignacion", "inversor", "permuta"];
/** Campos de CambiosVehiculo que viven en vehiculo_costos (privados) y su columna. */
const CAMPOS_COSTO: [keyof CambiosVehiculo, string][] = [
  ["costo", "costo"],
  ["precioVentaReal", "precio_venta_real"],
  ["propiedad", "propiedad"],
  ["participacionInversorPct", "participacion_inversor_pct"],
  ["comisionConsignacionPct", "comision_consignacion_pct"],
  ["comisionVendedor", "comision_vendedor"],
  ["vendedorId", "vendedor_id"],
];

export interface CambiosVehiculo {
  precio?: number | null;
  moneda?: Vehiculo["moneda"];
  km?: number | null;
  notas?: string | null;
  patente?: string | null;
  chasis?: string | null;
  motor?: string | null;
  ingreso?: number;
  /** Precio de adquisición. Exige el permiso «editar_costos»: sin él, la llamada falla en voz alta (no se ignora). */
  costo?: number | null;
  /** Lo que realmente se cobró al venderlo. También exige «editar_costos». */
  precioVentaReal?: number | null;
  /** Origen económico del auto y datos para repartir la ganancia (migración 0014). También exigen «editar_costos». */
  propiedad?: "propio" | "consignacion" | "inversor" | "permuta";
  participacionInversorPct?: number | null;
  comisionConsignacionPct?: number | null;
  comisionVendedor?: number | null;
  /** Quién vendió el auto (integrante de la agencia). Migración 0015. */
  vendedorId?: string | null;
}

/** Devuelve false si el vehículo no existe (en esta agencia) o no había nada que cambiar. */
export async function editarVehiculo(id: string, c: CambiosVehiculo): Promise<boolean> {
  const { ok, ag } = await enAgencia(async ({ q, ag, ambito }) => {
    const toca = (campo: keyof CambiosVehiculo) => Object.hasOwn(c, campo) && c[campo] !== undefined;
    if (CAMPOS_COSTO.some(([campo]) => toca(campo)) && !puede(ambito, "editar_costos")) throw new ErrorPermiso("editar_costos");
    const sets: string[] = [];
    const valores: unknown[] = [ag, id];
    for (const [campo, columna] of Object.entries(COLUMNAS_EDITABLES)) {
      const valor = (c as Record<string, unknown>)[campo];
      if (!Object.hasOwn(c, campo) || valor === undefined) continue;
      valores.push(valor);
      sets.push(`${columna} = $${valores.length}`);
    }
    const hayCostos = CAMPOS_COSTO.some(([campo]) => toca(campo));
    if (toca("propiedad") && !PROPIEDADES.includes(c.propiedad as string)) throw new Error("Origen no válido");
    for (const pc of ["participacionInversorPct", "comisionConsignacionPct"] as const) {
      const v = c[pc];
      if (toca(pc) && v !== null && (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 100)) throw new Error("El porcentaje va de 0 a 100");
    }
    if (toca("vendedorId") && c.vendedorId !== null) {
      // El vendedor tiene que ser del equipo ACTIVO de esta agencia (la clave foránea sola dejaría pasar a un usuario de otra).
      const [miembro] = await q.filas("SELECT 1 FROM private.equipo_basico() WHERE usuario_id = $1", [c.vendedorId]);
      if (!miembro) throw new Error("Esa persona no es del equipo de la agencia");
    }
    if (sets.length === 0 && !hayCostos) return { ok: false, ag };
    const [existe] = await q.filas("SELECT 1 FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, id]);
    if (!existe) return { ok: false, ag };
    if (sets.length) await q.ejecutar(`UPDATE vehiculos SET ${sets.join(", ")} WHERE agencia_id = $1 AND id = $2`, valores);
    if (hayCostos) {
      // Solo se tocan los campos que vienen: un costo no se borra por mandar solo el precio de venta.
      const tocados = CAMPOS_COSTO.filter(([campo]) => toca(campo));
      const cols = tocados.map(([, col]) => col);
      const vals = tocados.map(([campo]) => (c as Record<string, unknown>)[campo] ?? null);
      const marcas = vals.map((_, k) => `$${k + 5}`);
      await q.ejecutar(
        `INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, actualizado_por, actualizado_en${cols.map((x) => ", " + x).join("")})
         VALUES ($1, $2, $3, $4${marcas.map((x) => ", " + x).join("")})
         ON CONFLICT (agencia_id, vehiculo_id) DO UPDATE SET actualizado_por = EXCLUDED.actualizado_por, actualizado_en = EXCLUDED.actualizado_en${cols.map((x) => `, ${x} = EXCLUDED.${x}`).join("")}`,
        [ag, id, ambito.usuarioId, Date.now(), ...vals],
      );
    }
    return { ok: true, ag };
  });
  if (ok) avisarCambio("leads", ag);
  return ok;
}

/** Cambia el estado; al pasar a «vendido» deja el registro de la venta en la ficha. */
export async function cambiarEstadoVehiculo(id: string, estado: Vehiculo["estado"]): Promise<boolean> {
  const { cambiado, ag } = await enAgencia(async ({ q, ag }) => {
    const previo = await q.filas<{ estado: string; km: number | null }>("SELECT estado, km FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, id]);
    if (previo.length === 0 || previo[0].estado === estado) return { cambiado: false, ag };
    await q.ejecutar("UPDATE vehiculos SET estado = $1 WHERE agencia_id = $3 AND id = $2", [estado, id, ag]);
    if (estado === "vendido") {
      await q.ejecutar(
        `INSERT INTO vehiculo_eventos (agencia_id, id, vehiculo_id, tipo, fecha, km, titulo, ts) VALUES ($6, $1, $2, 'venta', $3, $4, 'Vendido', $5)`,
        [crypto.randomUUID(), id, hoyISO(), previo[0].km, Date.now(), ag],
      );
    }
    return { cambiado: true, ag };
  });
  if (cambiado) avisarCambio("leads", ag);
  return cambiado;
}

/** Borra el vehículo de ESTA agencia, con su ficha, sus fotos, sus costos y sus gastos (en cascada). */
export async function borrarVehiculo(id: string): Promise<boolean> {
  const { ok, ag } = await enAgencia(async ({ q, ag }) => ({ ok: (await q.ejecutar("DELETE FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, id])) > 0, ag }));
  if (ok) avisarCambio("leads", ag);
  return ok;
}

/**
 * Añade un registro a la ficha. Si trae `monto`, se guarda como gasto (tabla propia, con su permiso): sin el
 * permiso «editar_gastos» la llamada falla en voz alta en vez de perder el importe sin avisar.
 */
export async function agregarEventoVehiculo(
  vehiculoId: string,
  e: Omit<EventoVehiculo, "id" | "vehiculoId" | "ts">,
): Promise<boolean> {
  if (!FECHA_ISO.test(e.fecha)) return false;
  return enAgencia(async ({ q, ag, ambito }) => {
    if (e.monto !== null && e.monto !== undefined && !puede(ambito, "editar_gastos")) throw new ErrorPermiso("editar_gastos");
    const existe = await q.filas("SELECT 1 FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, vehiculoId]);
    if (existe.length === 0) return false;
    const id = crypto.randomUUID();
    const ts = Date.now();
    await q.ejecutar(
      `INSERT INTO vehiculo_eventos (agencia_id, id, vehiculo_id, tipo, fecha, km, titulo, detalle, gravedad, ts)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [ag, id, vehiculoId, e.tipo, e.fecha, e.km, e.titulo, e.detalle, e.gravedad, ts],
    );
    if (e.monto !== null && e.monto !== undefined) {
      await q.ejecutar(
        `INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, evento_id, tipo, concepto, monto, fecha, ts, creado_por)
         VALUES ($1, $2, $3, $4, 'otro', $5, $6, $7, $8, $9)`,
        [ag, `ev-${id}`, vehiculoId, id, e.titulo, e.monto, e.fecha, ts, ambito.usuarioId],
      );
    }
    return true;
  });
}

export async function borrarEventoVehiculo(id: string): Promise<boolean> {
  return enAgencia(async ({ q, ag, ambito }) => {
    const borrado = (await q.ejecutar("DELETE FROM vehiculo_eventos WHERE agencia_id = $1 AND id = $2", [ag, id])) > 0;
    // El gasto que nació de ese registro se va con él, si quien borra puede tocar gastos.
    if (borrado && puede(ambito, "editar_gastos")) await q.ejecutar("DELETE FROM vehiculo_gastos WHERE agencia_id = $1 AND evento_id = $2", [ag, id]);
    return borrado;
  });
}

export interface GastoVehiculo {
  id: string;
  vehiculoId: string;
  tipo: "reacondicionamiento" | "otro";
  concepto: string;
  monto: number;
  fecha: string;
}

/** Los gastos de un vehículo. Exige «ver_gastos»: sin él falla, no devuelve una lista vacía que parezca «sin gastos». */
export async function leerGastosVehiculo(vehiculoId: string): Promise<GastoVehiculo[]> {
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "ver_gastos");
    const f = await q.filas<{ id: string; vehiculo_id: string; tipo: GastoVehiculo["tipo"]; concepto: string; monto: number; fecha: string }>(
      "SELECT id, vehiculo_id, tipo, concepto, monto, fecha FROM vehiculo_gastos WHERE agencia_id = $1 AND vehiculo_id = $2 ORDER BY fecha DESC, ts DESC",
      [ag, vehiculoId],
    );
    return f.map((g) => ({ id: g.id, vehiculoId: g.vehiculo_id, tipo: g.tipo, concepto: g.concepto, monto: Number(g.monto), fecha: g.fecha }));
  });
}

export async function agregarGastoVehiculo(vehiculoId: string, g: Omit<GastoVehiculo, "id" | "vehiculoId">): Promise<string | null> {
  if (!FECHA_ISO.test(g.fecha) || !Number.isInteger(g.monto) || g.monto < 0 || !g.concepto.trim()) return null;
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "editar_gastos");
    const [existe] = await q.filas("SELECT 1 FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, vehiculoId]);
    if (!existe) return null;
    const id = crypto.randomUUID();
    await q.ejecutar(
      `INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, tipo, concepto, monto, fecha, ts, creado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [ag, id, vehiculoId, g.tipo, g.concepto.trim(), g.monto, g.fecha, Date.now(), ambito.usuarioId],
    );
    return id;
  });
}

export async function borrarGastoVehiculo(id: string): Promise<boolean> {
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "editar_gastos");
    return (await q.ejecutar("DELETE FROM vehiculo_gastos WHERE agencia_id = $1 AND id = $2", [ag, id])) > 0;
  });
}

/** El stock que ve el asistente: solo autos disponibles de SU agencia y sin datos internos (ni costos). */
export async function leerStockParaAsistente(): Promise<AutoParaAsistente[]> {
  return enAgencia(async ({ q, ag }) => {
    const v = await q.filas<FilaVehiculo>(
      `SELECT ${COLUMNAS_VEHICULO} FROM vehiculos WHERE agencia_id = $1 AND estado = 'disponible' ORDER BY ingreso DESC LIMIT 200`,
      [ag],
    );
    return v.map((x) => aVehiculo(x)).map(autoParaAsistente);
  });
}

export const MAXIMO_FOTOS_VEHICULO = 8;
const MAXIMO_BYTES_FOTO = 700_000; // base64 ya reducida en el navegador (~1280 px)

/** Guarda una foto (data URL jpeg/webp/png). Devuelve su id, o un texto con el motivo si no se pudo. */
export async function agregarFotoVehiculo(vehiculoId: string, dataUrl: string): Promise<{ id: string } | { error: string }> {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return { error: "La foto tiene que ser JPG, PNG o WebP" };
  if (m[2].length > MAXIMO_BYTES_FOTO) return { error: "La foto pesa demasiado: probá con otra más chica" };
  return enAgencia(async ({ q, ag }) => {
    const existe = await q.filas<{ n: number }>("SELECT COUNT(*)::int AS n FROM vehiculo_fotos WHERE agencia_id = $1 AND vehiculo_id = $2", [ag, vehiculoId]);
    if ((existe[0]?.n ?? 0) >= MAXIMO_FOTOS_VEHICULO) return { error: `Hasta ${MAXIMO_FOTOS_VEHICULO} fotos por vehículo` };
    const id = crypto.randomUUID();
    // La foto solo se guarda si el vehículo es de esta agencia: el INSERT … SELECT parte de sus propios vehículos.
    const n = await q.ejecutar(
      "INSERT INTO vehiculo_fotos (agencia_id, id, vehiculo_id, mime, datos, ts) SELECT agencia_id, $1, id, $3, $4, $5 FROM vehiculos WHERE agencia_id = $6 AND id = $2",
      [id, vehiculoId, m[1], m[2], Date.now(), ag],
    );
    return n > 0 ? { id } : { error: "Ese vehículo ya no existe" };
  });
}

export async function borrarFotoVehiculo(id: string): Promise<boolean> {
  return enAgencia(async ({ q, ag }) => (await q.ejecutar("DELETE FROM vehiculo_fotos WHERE agencia_id = $1 AND id = $2", [ag, id])) > 0);
}

/** Una foto de ESTA agencia, de cualquier vehículo (la usa el panel interno, con sesión). */
export async function leerFotoVehiculo(id: string): Promise<{ mime: string; datos: string } | null> {
  return enAgencia(async ({ q, ag }) => {
    const r = await q.filas<{ mime: string; datos: string }>("SELECT mime, datos FROM vehiculo_fotos WHERE agencia_id = $1 AND id = $2", [ag, id]);
    return r[0] ?? null;
  });
}

/** El slug de la agencia local (para las páginas públicas de una sola agencia). */
async function slugLocal(): Promise<string> {
  const bd = await abrir();
  const ambito = await ambitoActual(bd);
  const [f] = await bd.filas<{ slug: string }>("SELECT slug FROM agencias WHERE id = $1", [ambito.agenciaId]);
  return f.slug;
}

/** Una foto PÚBLICA: solo si es de un auto disponible de una agencia activa. Sin sesión. */
export async function leerFotoPublica(id: string, slug?: string): Promise<{ mime: string; datos: string } | null> {
  const s = slug ?? (await slugLocal());
  return enResolucion(async (q) => (await q.filas<{ mime: string; datos: string }>("SELECT mime, datos FROM publico.foto($1, $2)", [s, id]))[0] ?? null);
}

/** El catálogo PÚBLICO de una agencia: solo autos disponibles y solo columnas publicables (sin patente, chasis, motor, notas ni costos). */
export async function leerCatalogoPublico(slug?: string): Promise<Vehiculo[]> {
  const s = slug ?? (await slugLocal());
  const filasPublicas = await enResolucion((q) =>
    q.filas<{ id: string; codigo: string; marca: string; modelo: string; version: string | null; anio: number | null; km: number | null; color: string | null; precio: number | null; moneda: Vehiculo["moneda"]; estado: Vehiculo["estado"]; ingreso: number; fotos: string[] }>(
      "SELECT * FROM publico.catalogo($1)",
      [s],
    ),
  );
  return filasPublicas.map((f) => ({ ...f, ingreso: Number(f.ingreso), patente: null, chasis: null, motor: null, notas: null, costo: null, gastos: null, fotos: f.fotos ?? [] }));
}

export async function patenteDeVehiculo(id: string): Promise<string | null | undefined> {
  return enAgencia(async ({ q, ag }) => {
    const r = await q.filas<{ patente: string | null }>("SELECT patente FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, id]);
    return r.length === 0 ? undefined : r[0].patente;
  });
}
