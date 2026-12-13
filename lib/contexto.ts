import { createHmac } from "node:crypto";
import type { Conexion, Consultas } from "./conexion";

// El contexto multiagencia de cada transacción. La aplicación decide quién es el usuario y qué agencia
// tiene activa (a partir de la sesión, nunca de lo que mande el navegador), lo firma con HMAC y lo
// escribe con set_config(..., true) dentro de la transacción: al terminar, desaparece. La base de datos
// comprueba la firma y la caducidad y vuelve a comprobar membresía y estado de la agencia (migración 0005).
// La firma impide fabricar un contexto sin la clave; NO protege contra una aplicación comprometida que
// la conozca, y la clave nunca llega al navegador ni a los registros.

export type Via = "identidad" | "usuario" | "sistema" | "resolucion" | "plataforma";

export interface Contexto {
  via: Via;
  usuarioId?: string;
  agenciaId?: string;
}

/** Caducidad de un contexto: cubre una transacción, no una sesión. */
export const TTL_CONTEXTO_MS = 30_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los datos que cada vía necesita: así un contexto mal armado falla aquí, no en la base de datos. */
export function validarContexto(c: Contexto): void {
  const ok = (v?: string) => typeof v === "string" && UUID.test(v);
  const exige: Record<Via, { usuario: boolean; agencia: boolean }> = {
    identidad: { usuario: true, agencia: false },
    usuario: { usuario: true, agencia: true },
    sistema: { usuario: false, agencia: true },
    resolucion: { usuario: false, agencia: false },
    plataforma: { usuario: true, agencia: false },
  };
  const e = exige[c.via];
  if (!e) throw new Error("Contexto con vía desconocida");
  if (e.usuario && !ok(c.usuarioId)) throw new Error(`El contexto «${c.via}» necesita un usuario válido`);
  if (e.agencia && !ok(c.agenciaId)) throw new Error(`El contexto «${c.via}» necesita una agencia válida`);
}

export function firmarContexto(c: Contexto, clave: string, opciones: { ahora?: number; ttlMs?: number } = {}): string {
  validarContexto(c);
  const exp = (opciones.ahora ?? Date.now()) + (opciones.ttlMs ?? TTL_CONTEXTO_MS);
  const cuerpo = JSON.stringify({ v: c.via, u: c.usuarioId ?? null, a: c.agenciaId ?? null, exp });
  const firma = createHmac("sha256", Buffer.from(clave, "utf8")).update(cuerpo, "utf8").digest("hex");
  return `${cuerpo}|${firma}`;
}

/** La clave sale del entorno del servidor (CTX_SECRETO, mínimo 32 caracteres). Nunca se muestra ni se registra. */
export function claveDelContexto(env: Record<string, string | undefined> = process.env): string {
  const clave = env.CTX_SECRETO;
  if (!clave || clave.length < 32) throw new Error("Falta CTX_SECRETO (mínimo 32 caracteres) en el servidor");
  return clave;
}

/**
 * Ejecuta `trabajo` en UNA transacción, con el rol de ejecución (app_crm, sin BYPASSRLS) y el contexto
 * firmado. `SET LOCAL` y `set_config(..., true)` mueren con la transacción: una conexión reutilizada
 * no hereda nada. Todo el SQL del trabajo debe ir parametrizado.
 */
export async function conContexto<T>(
  bd: Pick<Conexion, "transaccion">,
  c: Contexto,
  trabajo: (q: Consultas) => Promise<T>,
  clave = claveDelContexto(),
  opciones: { rol?: boolean } = {},
): Promise<T> {
  const firmado = firmarContexto(c, clave);
  return bd.transaccion(async (q) => {
    // `set_config('role', …, true)` es SET LOCAL ROLE: un solo viaje y muere con la transacción.
    // `rol: false` (solo pruebas) deja la conexión con sus privilegios para comprobar que la propia capa de
    // datos filtra por agencia sin ayuda de RLS.
    if (opciones.rol === false) await q.filas("SELECT set_config('app.ctx', $1, true)", [firmado]);
    else await q.filas("SELECT set_config('app.ctx', $1, true), set_config('role', 'app_crm', true)", [firmado]);
    return trabajo(q);
  });
}
