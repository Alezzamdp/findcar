import { AsyncLocalStorage } from "node:async_hooks";
import type { Consultas } from "./conexion";
import type { Contexto } from "./contexto";

// El ámbito de agencia de lo que se está ejecutando: quién es (usuario o sistema), en qué agencia, con qué
// rol y qué permisos. Lo construye el SERVIDOR a partir de la sesión o del webhook, nunca a partir de lo
// que mande el navegador. Los permisos que se cargan aquí sirven para que el código también compruebe
// (defensa en profundidad); la base de datos los vuelve a comprobar con RLS.

export interface Ambito {
  ctx: Contexto;
  agenciaId: string;
  usuarioId: string | null;
  /** 'propietario' | 'administrador' | 'vendedor' | 'sistema'. */
  rol: string;
  permisos: ReadonlySet<string>;
}

export class ErrorPermiso extends Error {
  readonly permiso: string;
  constructor(permiso: string, mensaje = "No tienes permiso para hacer esto") {
    super(mensaje);
    this.name = "ErrorPermiso";
    this.permiso = permiso;
  }
}

const almacen = new AsyncLocalStorage<Ambito>();

/** Todo lo que se ejecute dentro de `fn` trabaja en ese ámbito. */
export function conAmbito<T>(ambito: Ambito, fn: () => Promise<T>): Promise<T> {
  return almacen.run(ambito, fn);
}

export function ambitoEnCurso(): Ambito | undefined {
  return almacen.getStore();
}

export function puede(ambito: Ambito, permiso: string): boolean {
  return ambito.permisos.has(permiso);
}

export function exigir(ambito: Ambito, permiso: string): void {
  if (!puede(ambito, permiso)) throw new ErrorPermiso(permiso);
}

/**
 * Carga rol y permisos comprobando que el usuario, la membresía y la agencia siguen activos. Se llama con la
 * conexión privilegiada del servidor (no con app_crm). Lanza ErrorPermiso si no hay acceso.
 */
export async function cargarAmbito(q: Consultas, ctx: Contexto): Promise<Ambito> {
  if (ctx.via === "sistema") {
    const [a] = await q.filas("SELECT 1 FROM agencias WHERE id = $1 AND estado = 'activa'", [ctx.agenciaId]);
    if (!a) throw new ErrorPermiso("agencia", "La agencia no existe o no está activa");
    return { ctx, agenciaId: ctx.agenciaId!, usuarioId: null, rol: "sistema", permisos: await permisosDe(q, "sistema") };
  }
  if (ctx.via !== "usuario") throw new Error(`El ámbito de datos de la agencia no admite la vía «${ctx.via}»`);
  const [m] = await q.filas<{ rol: string }>(
    `SELECT m.rol FROM membresias m JOIN usuarios u ON u.id = m.usuario_id JOIN agencias a ON a.id = m.agencia_id
     WHERE m.agencia_id = $1 AND m.usuario_id = $2 AND m.activa AND u.activo AND a.estado = 'activa'`,
    [ctx.agenciaId, ctx.usuarioId],
  );
  if (!m) throw new ErrorPermiso("membresia", "No tienes acceso a esa agencia");
  const permisos = await permisosDe(q, m.rol);
  const excepciones = await q.filas<{ permiso: string; concedido: boolean }>(
    "SELECT permiso, concedido FROM membresia_permisos WHERE agencia_id = $1 AND usuario_id = $2",
    [ctx.agenciaId, ctx.usuarioId],
  );
  for (const e of excepciones) {
    if (e.concedido) permisos.add(e.permiso);
    else permisos.delete(e.permiso);
  }
  return { ctx, agenciaId: ctx.agenciaId!, usuarioId: ctx.usuarioId!, rol: m.rol, permisos };
}

async function permisosDe(q: Consultas, rol: string): Promise<Set<string>> {
  const filas = await q.filas<{ permiso: string }>("SELECT permiso FROM rol_permisos WHERE rol = $1", [rol]);
  return new Set(filas.map((f) => f.permiso));
}

// ─── Modo SaaS: el ámbito sale de la sesión de la persona, nunca de la agencia local ────────────────────────

/** AUTH_MODO=saas: hay inicio de sesión por usuario y no existe «la agencia de siempre». */
export function modoSaas(env: Record<string, string | undefined> = process.env): boolean {
  return env.AUTH_MODO === "saas";
}

