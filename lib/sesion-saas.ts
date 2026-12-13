import { createHmac, timingSafeEqual } from "node:crypto";
import { cargarAmbito, ErrorPermiso, type Ambito } from "./agencia-actual";
import type { Consultas } from "./conexion";

// La sesión del modo SaaS: una cookie firmada con HMAC (SESION_SECRETO, mínimo 32 caracteres) que solo dice
// QUIÉN es (usuario) y QUÉ agencia tiene elegida. Nunca dice qué puede hacer: en cada petición el servidor
// comprueba en la base de datos que la persona sigue activa y sigue siendo miembro de esa agencia. Una
// membresía revocada o una agencia suspendida cortan el acceso en la siguiente petición, aunque la cookie
// siga sin caducar. Lo que mande el navegador (cuerpo, URL, cabeceras) nunca decide la agencia.

export const COOKIE_SESION = "agenciapp_s";
export const DURACION_SESION_MS = 12 * 60 * 60 * 1000;

export interface Sesion {
  u: string;
  a: string | null;
  exp: number;
  /** Cuándo se emitió (ms). Las cookies anteriores a `usuarios.sesiones_desde` quedan invalidadas. 0 en cookies viejas. */
  iat: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function secreto(env: Record<string, string | undefined> = process.env): string {
  const s = env.SESION_SECRETO;
  if (!s || s.length < 32) throw new Error("Falta SESION_SECRETO (mínimo 32 caracteres) en el servidor");
  return s;
}

const firma = (payload: string, s: string) => createHmac("sha256", s).update(payload).digest();

export function firmarSesionSaas(s: { u: string; a: string | null }, ahora = Date.now(), env?: Record<string, string | undefined>): string {
  if (!UUID.test(s.u) || (s.a !== null && !UUID.test(s.a))) throw new Error("Sesión con identificadores no válidos");
  const payload = Buffer.from(JSON.stringify({ u: s.u, a: s.a, exp: ahora + DURACION_SESION_MS, iat: ahora } satisfies Sesion)).toString("base64url");
  return `${payload}.${firma(payload, secreto(env)).toString("base64url")}`;
}

/** La sesión si la cookie la firmó este servidor y no venció; null en cualquier otro caso. Nunca lanza. */
export function leerSesionSaas(valor: string | null | undefined, ahora = Date.now(), env?: Record<string, string | undefined>): Sesion | null {
  try {
    if (!valor) return null;
    const partes = valor.split(".");
    if (partes.length !== 2 || !partes[0] || !partes[1]) return null;
    const esperada = firma(partes[0], secreto(env));
    const dada = Buffer.from(partes[1], "base64url");
    if (dada.length !== esperada.length || !timingSafeEqual(dada, esperada)) return null;
    const s = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8")) as Partial<Sesion>;
    if (typeof s.exp !== "number" || s.exp <= ahora || typeof s.u !== "string" || !UUID.test(s.u)) return null;
    if (s.a !== null && !(typeof s.a === "string" && UUID.test(s.a))) return null;
    return { u: s.u, a: s.a ?? null, exp: s.exp, iat: typeof s.iat === "number" ? s.iat : 0 };
  } catch {
    return null;
  }
}

/** HttpOnly + SameSite=Lax; Secure salvo con AUTH_COOKIE_INSEGURA=1 (solo para probar en http://localhost). */
export function cabeceraSesionSaas(valor: string, env: Record<string, string | undefined> = process.env): string {
  const seguro = env.AUTH_COOKIE_INSEGURA === "1" ? "" : "; Secure";
  return `${COOKIE_SESION}=${valor}; HttpOnly${seguro}; SameSite=Lax; Path=/; Max-Age=${DURACION_SESION_MS / 1000}`;
}

export function cookieSesionCaducada(env: Record<string, string | undefined> = process.env): string {
  const seguro = env.AUTH_COOKIE_INSEGURA === "1" ? "" : "; Secure";
  return `${COOKIE_SESION}=; HttpOnly${seguro}; SameSite=Lax; Path=/; Max-Age=0`;
}

/** Lo que el proxy puede comprobar sin base de datos: la firma y el vencimiento. */
export function cookieSaasFirmada(valor: string | null, ahora = Date.now()): boolean {
  return leerSesionSaas(valor, ahora) !== null;
}

/**
 * El ámbito de la petición en curso a partir de su cookie, con la membresía comprobada en la base de datos.
 * Lo usa bd.ts en modo SaaS. Lanza ErrorPermiso si no hay sesión, no hay agencia elegida o ya no hay acceso.
 */
export async function ambitoDeLaPeticion(): Promise<Ambito> {
  const { cookies } = await import("next/headers");
  const { conexionBd } = await import("./bd");
  const s = leerSesionSaas((await cookies()).get(COOKIE_SESION)?.value);
  if (!s) throw new ErrorPermiso("sesion", "Tienes que iniciar sesión");
  const bd = await conexionBd();
  if (await sesionRevocada(bd, s)) throw new ErrorPermiso("sesion", "Tienes que iniciar sesión");
  if (!s.a) throw new ErrorPermiso("agencia", "Elige una agencia");
  return cargarAmbito(bd, { via: "usuario", usuarioId: s.u, agenciaId: s.a });
}

/** La sesión de la petición en curso, ya comprobada contra el cierre de sesión del servidor. */
export async function sesionDeLaPeticion(): Promise<Sesion | null> {
  const { cookies } = await import("next/headers");
  const s = leerSesionSaas((await cookies()).get(COOKIE_SESION)?.value);
  if (!s) return null;
  const { conexionBd } = await import("./bd");
  return (await sesionRevocada(await conexionBd(), s)) ? null : s;
}

/** true si la persona cerró sesión (o cambió la contraseña) después de emitirse esta cookie, o si ya no existe. */
export async function sesionRevocada(q: Consultas, s: Sesion): Promise<boolean> {
  const [u] = await q.filas<{ d: string | number }>("SELECT sesiones_desde AS d FROM usuarios WHERE id = $1 AND activo", [s.u]);
  return !u || Number(u.d) > s.iat;
}

/** Invalida en el servidor todas las sesiones emitidas hasta ahora para esta persona. */
export async function revocarSesiones(q: Consultas, usuarioId: string, ahora = Date.now()): Promise<void> {
  await q.ejecutar("UPDATE usuarios SET sesiones_desde = GREATEST(sesiones_desde, $2) WHERE id = $1", [usuarioId, ahora]);
}
