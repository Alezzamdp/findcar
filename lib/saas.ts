import { createHash, randomBytes } from "node:crypto";
import { ErrorPermiso, exigir } from "./agencia-actual";
import { enAgencia, enContexto } from "./bd";
import type { Consultas } from "./conexion";
import { comprobarClave, errorDeClavePanel, hashClave } from "./sesion";

// Los casos de uso del SaaS: identidad, agencias de una persona, equipo e invitaciones, y administración de la
// plataforma. Toda la autoridad vive en la base de datos (contexto firmado + RLS + funciones SECURITY DEFINER);
// aquí solo se ordenan las llamadas y se traducen los errores. Ninguna función recibe un agencia_id del
// navegador para decidir a qué agencia se accede: la agencia sale de la sesión y la base la vuelve a comprobar.

export type RolAgencia = "propietario" | "administrador" | "vendedor";
export const ROLES: readonly RolAgencia[] = ["propietario", "administrador", "vendedor"];

/** Un error que se le puede enseñar tal cual a la persona. */
export class ErrorSaas extends Error {
  readonly codigo: "invalido" | "conflicto" | "no-encontrado" | "limite";
  constructor(mensaje: string, codigo: ErrorSaas["codigo"] = "invalido") {
    super(mensaje);
    this.name = "ErrorSaas";
    this.codigo = codigo;
  }
}

const VIGENCIA_INVITACION_MS = 7 * 24 * 60 * 60 * 1000;
const VIGENCIA_REINICIO_MS = 60 * 60 * 1000;

/** Convierte los errores de Postgres que son reglas de negocio en errores para la persona. */
function traducir(e: unknown): never {
  const err = e as { code?: string; message?: string };
  if (err?.code === "42501") {
    throw new ErrorPermiso("base", /no válida|venci|enlace/i.test(err.message ?? "") ? (err.message as string) : "No tienes permiso para hacer esto");
  }
  if (err?.code === "23505" || err?.code === "22023" || err?.code === "23514" || /propietario activo/.test(err?.message ?? "")) {
    throw new ErrorSaas(err.message ?? "Datos no válidos", err.code === "23505" ? "conflicto" : "invalido");
  }
  if (/row-level security/i.test(err?.message ?? "")) throw new ErrorPermiso("rls", "No tienes permiso para hacer esto");
  throw e;
}

export async function conTraduccion<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    return traducir(e);
  }
}

export const nuevoToken = () => randomBytes(32).toString("base64url");
export const hashDeToken = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
const correo = (e: string) => e.trim().toLowerCase();
const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ─── Identidad (modo local de prueba) ─────────────────────────────────────────────────────────────

let hashFalso: Promise<string> | undefined;

/**
 * Entra con correo y contraseña guardada en esta base (MODO LOCAL DE PRUEBA, sin Supabase Auth). Devuelve el id del
 * usuario o null. Tarda lo mismo exista o no el correo, para no enseñar quién tiene cuenta.
 */
export async function entrarLocal(email: string, clave: string): Promise<string | null> {
  const [c] = await enContexto({ via: "resolucion" }, (q) =>
    q.filas<{ usuario_id: string; hash: string }>("SELECT * FROM private.credencial_de($1)", [correo(email)]),
  );
  hashFalso ??= hashClave("contraseña-que-nadie-tiene");
  const ok = await comprobarClave(clave, c?.hash ?? (await hashFalso));
  return c && ok ? c.usuario_id : null;
}

export function validarClave(clave: unknown): string {
  const e = errorDeClavePanel(clave);
  if (e) throw new ErrorSaas(e);
  return clave as string;
}

export interface InfoInvitacion {
  email: string;
  rol: RolAgencia;
  agencia: string;
  tipo: "equipo" | "activacion";
  estado: "pendiente" | "usada" | "revocada" | "vencida" | "agencia_inactiva";
  expiraEn: number;
  cuentaExiste: boolean;
}

/** Lo que dice un enlace de invitación (sin necesidad de tener cuenta). null si el enlace no existe. */
export async function infoInvitacion(token: string): Promise<InfoInvitacion | null> {
  if (!token || token.length > 200) return null;
  const [f] = await enContexto({ via: "resolucion" }, (q) =>
    q.filas<{ email: string; rol: RolAgencia; agencia: string; tipo: "equipo" | "activacion"; estado: InfoInvitacion["estado"]; expira_en: number; cuenta_existe: boolean }>(
      "SELECT * FROM private.invitacion_por_token($1)",
      [token],
    ),
  );
  return f ? { email: f.email, rol: f.rol, agencia: f.agencia, tipo: f.tipo, estado: f.estado, expiraEn: f.expira_en, cuentaExiste: f.cuenta_existe } : null;
}

/** Crea la cuenta (modo local) de quien llega con un enlace de invitación y devuelve su id. */
export async function registrarLocalPorInvitacion(token: string, nombre: string, clave: string): Promise<string> {
  validarClave(clave);
  const hash = await hashClave(clave);
  return conTraduccion(async () => {
    const [r] = await enContexto({ via: "resolucion" }, (q) =>
      q.filas<{ id: string }>("SELECT private.registrar_por_invitacion($1, $2, $3) AS id", [token, nombre.trim().slice(0, 120), hash]),
    );
    return r.id;
  });
}

/** Acepta una invitación estando identificado: el correo de la cuenta tiene que ser el invitado. Devuelve la agencia. */
export async function aceptarInvitacion(usuarioId: string, token: string): Promise<string> {
  return conTraduccion(async () => {
    const [r] = await enContexto({ via: "identidad", usuarioId }, (q) => q.filas<{ id: string }>("SELECT private.aceptar_invitacion($1) AS id", [token]));
    return r.id;
  });
}

/**
 * Pide restablecer la contraseña (modo local). Devuelve el token solo si la cuenta existe: quien llama decide si lo
 * manda por correo; la respuesta a la persona es siempre la misma exista o no la cuenta.
 */
export async function pedirReinicioLocal(email: string): Promise<string | null> {
  const token = nuevoToken();
  const [r] = await enContexto({ via: "resolucion" }, (q) =>
    q.filas<{ ok: boolean }>("SELECT private.pedir_reinicio_clave($1, $2, $3) AS ok", [correo(email), hashDeToken(token), Date.now() + VIGENCIA_REINICIO_MS]),
  );
  return r.ok ? token : null;
}

export async function aplicarReinicioLocal(token: string, clave: string): Promise<void> {
  validarClave(clave);
  const hash = await hashClave(clave);
  await conTraduccion(() => enContexto({ via: "resolucion" }, (q) => q.filas("SELECT private.aplicar_reinicio_clave($1, $2)", [token, hash])));
}

/** Liga una identidad de Supabase Auth (sub + correo verificado) con el usuario del CRM. null = no está dado de alta. */
export async function usuarioDeAuth(authId: string, email: string): Promise<string | null> {
  const [r] = await enContexto({ via: "resolucion" }, (q) => q.filas<{ id: string | null }>("SELECT private.usuario_por_auth($1, $2) AS id", [authId, correo(email)]));
  return r.id;
}

export async function crearUsuarioPorInvitacion(token: string, nombre: string): Promise<string | null> {
  const [r] = await conTraduccion(() =>
    enContexto({ via: "resolucion" }, (q) => q.filas<{ id: string | null }>("SELECT private.crear_usuario_por_invitacion($1, $2) AS id", [token, nombre.trim().slice(0, 120)])),
  );
  return r.id;
}

// ─── Las agencias de una persona ──────────────────────────────────────────────────────────────────

export interface MiAgencia {
  id: string;
  slug: string;
  nombre: string;
  rol: RolAgencia;
  estado: string;
  /** Si se puede entrar ahora: membresía activa y agencia activa. */
  disponible: boolean;
}

export interface Perfil {
  id: string;
  email: string;
  nombre: string;
  esPlataforma: boolean;
}

export async function perfilDe(usuarioId: string): Promise<Perfil | null> {
  // Dos transacciones seguidas, nunca anidadas: con una sola conexión (PGlite) una dentro de otra se bloquea.
  const [u] = await enContexto({ via: "identidad", usuarioId }, (q) =>
    q.filas<{ id: string; email: string; nombre: string }>("SELECT id, email, nombre FROM usuarios WHERE id = $1", [usuarioId]),
  );
  if (!u) return null;
  return { ...u, esPlataforma: await esPlataforma(usuarioId) };
}

export async function esPlataforma(usuarioId: string): Promise<boolean> {
  return enContexto({ via: "plataforma", usuarioId }, async (q) => (await q.filas<{ r: boolean }>("SELECT private.es_plataforma() AS r"))[0].r);
}

export async function misAgencias(usuarioId: string): Promise<MiAgencia[]> {
  const f = await enContexto({ via: "identidad", usuarioId }, (q) =>
    q.filas<{ id: string; slug: string; nombre: string; rol: RolAgencia; estado: string; activa: boolean }>(
      `SELECT a.id, a.slug, a.nombre, m.rol, a.estado, m.activa
       FROM membresias m JOIN agencias a ON a.id = m.agencia_id WHERE m.usuario_id = $1 ORDER BY a.nombre`,
      [usuarioId],
    ),
  );
  return f.map((x) => ({ id: x.id, slug: x.slug, nombre: x.nombre, rol: x.rol, estado: x.estado, disponible: x.activa && x.estado === "activa" }));
}

// ─── Equipo e invitaciones (dentro de la agencia de la sesión) ────────────────────────────────────

export interface Integrante {
  usuarioId: string;
  email: string;
  nombre: string;
  rol: RolAgencia;
  activa: boolean;
  desde: number;
  ultimaActividad: number | null;
  esYo: boolean;
}

export async function listarEquipo(): Promise<Integrante[]> {
  const f = await conTraduccion(() =>
    enAgencia(({ q, ambito }) => {
      exigir(ambito, "gestionar_usuarios");
      return q.filas<{ usuario_id: string; email: string; nombre: string; rol: RolAgencia; activa: boolean; desde: number; ultima_actividad: number | null; es_yo: boolean }>(
        "SELECT * FROM private.listar_equipo()",
      );
    }),
  );
  return f.map((x) => ({ usuarioId: x.usuario_id, email: x.email, nombre: x.nombre, rol: x.rol, activa: x.activa, desde: x.desde, ultimaActividad: x.ultima_actividad, esYo: x.es_yo }));
}

export interface InvitacionPendiente {
  id: string;
  email: string;
  rol: RolAgencia;
  tipo: string;
  estado: "pendiente" | "vencida" | "usada" | "revocada";
  creadaEn: number;
  expiraEn: number;
  envios: number;
}

export async function listarInvitaciones(): Promise<InvitacionPendiente[]> {
  const f = await conTraduccion(() =>
    enAgencia(({ q }) =>
      q.filas<{ id: string; email: string; rol: RolAgencia; tipo: string; creada_en: number; expira_en: number; usada_en: number | null; revocada_en: number | null; envios: number }>(
        "SELECT id, email, rol, tipo, creada_en, expira_en, usada_en, revocada_en, envios FROM invitaciones ORDER BY creada_en DESC LIMIT 200",
      ),
    ),
  );
  const ahora = Date.now();
  return f.map((x) => ({
    id: x.id,
    email: x.email,
    rol: x.rol,
    tipo: x.tipo,
    estado: x.usada_en ? "usada" : x.revocada_en ? "revocada" : x.expira_en <= ahora ? "vencida" : "pendiente",
    creadaEn: x.creada_en,
    expiraEn: x.expira_en,
    envios: x.envios,
  }));
}

/** El enlace de una invitación. Es lo único que hay que mandar: el token solo existe aquí, la base guarda su hash. */
export const enlaceDeInvitacion = (base: string, token: string) => `${base.replace(/\/$/, "")}/invitacion?token=${encodeURIComponent(token)}`;

export async function invitar(email: string, rol: RolAgencia): Promise<{ id: string; token: string }> {
  const e = correo(email);
  if (!CORREO.test(e)) throw new ErrorSaas("Escribe un correo válido");
  if (!ROLES.includes(rol)) throw new ErrorSaas("Elige un rol válido");
  const token = nuevoToken();
  const id = await conTraduccion(async () => {
    const [r] = await enAgencia(({ q }) =>
      q.filas<{ id: string }>("SELECT private.invitar($1, $2, $3, $4) AS id", [e, rol, hashDeToken(token), Date.now() + VIGENCIA_INVITACION_MS]),
    );
    return r.id;
  });
  return { id, token };
}

export async function reenviarInvitacion(id: string): Promise<{ token: string }> {
  const token = nuevoToken();
  await conTraduccion(() =>
    enAgencia(({ q }) => q.filas("SELECT private.reenviar_invitacion($1, $2, $3)", [id, hashDeToken(token), Date.now() + VIGENCIA_INVITACION_MS])),
  );
  return { token };
}

export async function revocarInvitacion(id: string): Promise<void> {
  await conTraduccion(() => enAgencia(({ q }) => q.filas("SELECT private.revocar_invitacion($1)", [id])));
}

/** Cambia el rol de otra persona de la agencia. La base impide cambiarse a uno mismo, subir a propietario sin serlo y dejar la agencia sin propietario. */
export async function cambiarRol(usuarioId: string, rol: RolAgencia): Promise<void> {
  if (!ROLES.includes(rol)) throw new ErrorSaas("Elige un rol válido");
  await conTraduccion(async () => {
    const n = await enAgencia(({ q, ag }) => q.ejecutar("UPDATE membresias SET rol = $1 WHERE agencia_id = $2 AND usuario_id = $3", [rol, ag, usuarioId]));
    if (n === 0) throw new ErrorPermiso("gestionar_usuarios", "No puedes cambiar el rol de esa persona");
  });
}

/** Suspende o reactiva a una persona dentro de la agencia (su cuenta sigue existiendo y puede estar en otras agencias). */
export async function fijarActiva(usuarioId: string, activa: boolean): Promise<void> {
  await conTraduccion(async () => {
    const n = await enAgencia(({ q, ag }) => q.ejecutar("UPDATE membresias SET activa = $1 WHERE agencia_id = $2 AND usuario_id = $3", [activa, ag, usuarioId]));
    if (n === 0) throw new ErrorPermiso("gestionar_usuarios", "No puedes cambiar a esa persona");
  });
}

// ─── Datos de la agencia de la sesión ─────────────────────────────────────────────────────────────

export interface DatosAgencia {
  id: string;
  slug: string;
  nombre: string;
  nombreLegal: string | null;
  cuit: string | null;
  direccion: string | null;
  telefono: string | null;
  emailContacto: string | null;
  pais: string;
  idioma: string;
  zonaHoraria: string;
  estado: string;
  plan: string;
}

interface FilaAgencia {
  id: string; slug: string; nombre: string; nombre_legal: string | null; cuit: string | null; direccion: string | null; telefono: string | null;
  email_contacto: string | null; pais: string; idioma: string; zona_horaria: string; estado: string; plan: string;
}
const aAgencia = (f: FilaAgencia): DatosAgencia => ({
  id: f.id, slug: f.slug, nombre: f.nombre, nombreLegal: f.nombre_legal, cuit: f.cuit, direccion: f.direccion, telefono: f.telefono,
  emailContacto: f.email_contacto, pais: f.pais, idioma: f.idioma, zonaHoraria: f.zona_horaria, estado: f.estado, plan: f.plan,
});

export async function leerMiAgencia(): Promise<DatosAgencia> {
  const [f] = await enAgencia(({ q, ag }) =>
    q.filas<FilaAgencia>(
      "SELECT id, slug, nombre, nombre_legal, cuit, direccion, telefono, email_contacto, pais, idioma, zona_horaria, estado, plan FROM agencias WHERE id = $1",
      [ag],
    ),
  );
  return aAgencia(f);
}

export type CambiosAgencia = Partial<Pick<DatosAgencia, "nombre" | "nombreLegal" | "cuit" | "direccion" | "telefono" | "emailContacto" | "pais" | "idioma" | "zonaHoraria">>;

const vacioANull = (v: string | null | undefined) => (v == null || v.trim() === "" ? null : v.trim());

function validarDatos(c: CambiosAgencia): void {
  if (c.nombre !== undefined && (c.nombre.trim().length < 1 || c.nombre.length > 120)) throw new ErrorSaas("El nombre comercial es obligatorio (hasta 120 caracteres)");
  if (c.cuit && !/^[0-9]{2}-?[0-9]{8}-?[0-9]$/.test(c.cuit)) throw new ErrorSaas("El CUIT tiene que ser 11 dígitos (por ejemplo 30-12345678-9)");
  if (c.emailContacto && !CORREO.test(c.emailContacto)) throw new ErrorSaas("El correo de contacto no es válido");
  if (c.zonaHoraria) {
    try {
      new Intl.DateTimeFormat("es", { timeZone: c.zonaHoraria });
    } catch {
      throw new ErrorSaas("La zona horaria no es válida");
    }
  }
}

/** Edita los datos de la agencia de la sesión (propietario o quien tenga «configurar»). Lo vuelve a comprobar RLS. */
export async function editarMiAgencia(c: CambiosAgencia): Promise<void> {
  validarDatos(c);
  await conTraduccion(async () => {
    const sets: string[] = [];
    const v: unknown[] = [];
    const col = (n: string, val: unknown) => {
      v.push(val);
      sets.push(`${n} = $${v.length}`);
    };
    if (c.nombre !== undefined) col("nombre", c.nombre.trim());
    if (c.nombreLegal !== undefined) col("nombre_legal", vacioANull(c.nombreLegal));
    if (c.cuit !== undefined) col("cuit", vacioANull(c.cuit));
    if (c.direccion !== undefined) col("direccion", vacioANull(c.direccion));
    if (c.telefono !== undefined) col("telefono", vacioANull(c.telefono));
    if (c.emailContacto !== undefined) col("email_contacto", vacioANull(c.emailContacto));
    if (c.pais !== undefined) col("pais", c.pais.trim().toUpperCase().slice(0, 2) || "AR");
    if (c.idioma !== undefined) col("idioma", c.idioma.trim() || "es-AR");
    if (c.zonaHoraria !== undefined) col("zona_horaria", c.zonaHoraria.trim());
    if (!sets.length) return;
    const n = await enAgencia(({ q, ag }) => {
      v.push(ag);
      return q.ejecutar(`UPDATE agencias SET ${sets.join(", ")} WHERE id = $${v.length}`, v);
    });
    if (n === 0) throw new ErrorPermiso("configurar", "No tienes permiso para cambiar los datos de la agencia");
  });
}

// ─── Plataforma ───────────────────────────────────────────────────────────────────────────────────

export interface ResumenAgencia {
  id: string;
  slug: string;
  nombre: string;
  estado: string;
  plan: string;
  creadaEn: number;
  propietarioEmail: string | null;
  usuariosActivos: number;
  invitacionesPendientes: number;
  whatsappVerificado: boolean;
  ultimaActividad: number | null;
  usoMesUsd: number;
  usosMes: number;
  erroresIaMes: number;
  limiteMensualUsd: number | null;
  limiteDiarioUsd: number | null;
  bloquear: boolean | null;
}

const enPlataforma = <T>(usuarioId: string, f: (q: Consultas) => Promise<T>) => conTraduccion(() => enContexto({ via: "plataforma", usuarioId }, f));

const num = (v: unknown): number | null => (v == null ? null : Number(v));

export async function listarAgenciasPlataforma(usuarioId: string): Promise<ResumenAgencia[]> {
  const f = await enPlataforma(usuarioId, (q) => q.filas<Record<string, unknown>>("SELECT * FROM private.listar_agencias_plataforma()"));
  return f.map((x) => ({
    id: x.id as string, slug: x.slug as string, nombre: x.nombre as string, estado: x.estado as string, plan: x.plan as string,
    creadaEn: Number(x.creada_en), propietarioEmail: (x.propietario_email as string | null) ?? null, usuariosActivos: Number(x.usuarios_activos),
    invitacionesPendientes: Number(x.invitaciones_pendientes), whatsappVerificado: x.whatsapp_verificado === true, ultimaActividad: num(x.ultima_actividad),
    usoMesUsd: Number(x.uso_mes_usd), usosMes: Number(x.usos_mes), erroresIaMes: Number(x.errores_ia_mes),
    limiteMensualUsd: num(x.limite_mensual_usd), limiteDiarioUsd: num(x.limite_diario_usd), bloquear: (x.bloquear as boolean | null) ?? null,
  }));
}

export async function leerAgenciaPlataforma(usuarioId: string, agenciaId: string): Promise<DatosAgencia | null> {
  const [f] = await enPlataforma(usuarioId, (q) => q.filas<FilaAgencia>("SELECT * FROM private.agencia_plataforma($1)", [agenciaId]));
  return f ? aAgencia(f) : null;
}

export interface AltaAgencia extends CambiosAgencia {
  slug: string;
  nombre: string;
  propietarioEmail: string;
  plan?: string;
}

const SLUG = /^[a-z0-9][a-z0-9-]{1,40}$/;

/** Alta de una agencia, atómica: agencia, ajustes, conexiones, límites, propietario con membresía, invitación de activación y auditoría. */
export async function altaAgencia(usuarioId: string, d: AltaAgencia): Promise<{ agenciaId: string; tokenActivacion: string }> {
  if (!SLUG.test(d.slug)) throw new ErrorSaas("El identificador usa minúsculas, números y guiones (2 a 41 caracteres)");
  validarDatos(d);
  if (!CORREO.test(correo(d.propietarioEmail))) throw new ErrorSaas("Escribe el correo del propietario");
  const token = nuevoToken();
  const datos = {
    nombre_legal: d.nombreLegal ?? "", cuit: d.cuit ?? "", direccion: d.direccion ?? "", telefono: d.telefono ?? "", email_contacto: d.emailContacto ?? "",
    pais: d.pais ?? "", idioma: d.idioma ?? "", zona_horaria: d.zonaHoraria ?? "", plan: d.plan ?? "",
  };
  const id = await enPlataforma(usuarioId, async (q) => {
    const [r] = await q.filas<{ id: string }>("SELECT private.alta_agencia($1, $2, $3, $4::text::jsonb, $5, $6) AS id", [
      d.slug, d.nombre.trim(), correo(d.propietarioEmail), JSON.stringify(datos), hashDeToken(token), Date.now() + VIGENCIA_INVITACION_MS,
    ]);
    return r.id;
  });
  return { agenciaId: id, tokenActivacion: token };
}

export async function editarAgenciaPlataforma(usuarioId: string, agenciaId: string, c: CambiosAgencia & { plan?: string }): Promise<void> {
  validarDatos(c);
  const datos: Record<string, string> = {};
  if (c.nombre !== undefined) datos.nombre = c.nombre.trim();
  if (c.nombreLegal !== undefined) datos.nombre_legal = c.nombreLegal ?? "";
  if (c.cuit !== undefined) datos.cuit = c.cuit ?? "";
  if (c.direccion !== undefined) datos.direccion = c.direccion ?? "";
  if (c.telefono !== undefined) datos.telefono = c.telefono ?? "";
  if (c.emailContacto !== undefined) datos.email_contacto = c.emailContacto ?? "";
  if (c.plan !== undefined) datos.plan = c.plan;
  await enPlataforma(usuarioId, (q) => q.filas("SELECT private.editar_agencia_plataforma($1, $2::text::jsonb)", [agenciaId, JSON.stringify(datos)]));
}

export async function cambiarEstadoAgencia(usuarioId: string, agenciaId: string, estado: "activa" | "suspendida"): Promise<void> {
  await enPlataforma(usuarioId, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, $2)", [agenciaId, estado]));
}

export async function fijarLimitesIa(
  usuarioId: string,
  agenciaId: string,
  l: { diarioUsd: number | null; mensualUsd: number | null; bloquear: boolean; alertaPct: number },
): Promise<void> {
  for (const v of [l.diarioUsd, l.mensualUsd]) if (v !== null && (!Number.isFinite(v) || v < 0)) throw new ErrorSaas("Los límites son importes en USD, cero o más (vacío = sin límite)");
  if (!Number.isInteger(l.alertaPct) || l.alertaPct < 1 || l.alertaPct > 100) throw new ErrorSaas("La alerta es un porcentaje entre 1 y 100");
  await enPlataforma(usuarioId, (q) =>
    q.filas("SELECT private.fijar_limites_ia($1, $2, $3, $4, $5)", [agenciaId, l.diarioUsd, l.mensualUsd, l.bloquear, l.alertaPct]),
  );
}

export async function fijarPrecioModeloIa(usuarioId: string, modelo: string, entradaUsdPorMillon: number, salidaUsdPorMillon: number): Promise<void> {
  if (!modelo.trim() || [entradaUsdPorMillon, salidaUsdPorMillon].some((v) => !Number.isFinite(v) || v < 0)) throw new ErrorSaas("Modelo y precios por millón de tokens, cero o más");
  await enPlataforma(usuarioId, (q) => q.filas("SELECT private.fijar_precio_modelo_ia($1, $2, $3)", [modelo.trim(), entradaUsdPorMillon, salidaUsdPorMillon]));
}

export async function listarPreciosIa(usuarioId: string): Promise<{ modelo: string; entrada: number; salida: number }[]> {
  const f = await enPlataforma(usuarioId, (q) => q.filas<{ modelo: string; usd_millon_entrada: string; usd_millon_salida: string }>("SELECT * FROM private.listar_precios_ia()"));
  return f.map((x) => ({ modelo: x.modelo, entrada: Number(x.usd_millon_entrada), salida: Number(x.usd_millon_salida) }));
}
