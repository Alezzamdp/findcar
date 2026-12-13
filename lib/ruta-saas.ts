import { NextResponse } from "next/server";
import { ErrorPermiso } from "./agencia-actual";
import { ErrorSaas, esPlataforma } from "./saas";
import { logError } from "./log";
import { COOKIE_SESION, leerSesionSaas, sesionRevocada, type Sesion } from "./sesion-saas";

// Lo común de las rutas /api del modo SaaS: leer el JSON, exigir la sesión o la plataforma y convertir los
// errores en respuestas. Ninguna ruta confía en un agencia_id del cuerpo: la agencia sale de la cookie firmada
// y la membresía la comprueba la base de datos en cada petición.

export const json = (datos: unknown, status = 200, cabeceras?: Record<string, string | string[]>) => {
  const r = NextResponse.json(datos, { status, headers: { "Cache-Control": "no-store" } });
  for (const [k, v] of Object.entries(cabeceras ?? {})) for (const x of Array.isArray(v) ? v : [v]) r.headers.append(k, x);
  return r;
};

export async function cuerpo<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const t = await req.text();
    if (t.length > 20_000) throw new ErrorSaas("La petición es demasiado grande");
    const v = JSON.parse(t || "{}");
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw new Error("no objeto");
    return v as T;
  } catch (e) {
    if (e instanceof ErrorSaas) throw e;
    throw new ErrorSaas("La petición no es un JSON válido");
  }
}

export const texto = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");

/** La sesión de la cookie de esta petición, o ErrorPermiso («sesion» → 401). */
export async function sesionDe(req: Request): Promise<Sesion> {
  const crudo = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE_SESION}=`))?.slice(COOKIE_SESION.length + 1);
  const s = leerSesionSaas(crudo);
  if (!s) throw new ErrorPermiso("sesion", "Tienes que iniciar sesión");
  const { conexionBd } = await import("./bd");
  if (await sesionRevocada(await conexionBd(), s)) throw new ErrorPermiso("sesion", "Tienes que iniciar sesión");
  return s;
}

export async function plataformaDe(req: Request): Promise<string> {
  const s = await sesionDe(req);
  if (!(await esPlataforma(s.u))) throw new ErrorPermiso("plataforma", "Solo para la administración de la plataforma");
  return s.u;
}

export function ipDe(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "desconocida";
}

/** Dirección pública para armar enlaces: APP_URL_PUBLICA si existe; si no, la de la petición. */
export function baseUrl(req: Request, env: Record<string, string | undefined> = process.env): string {
  if (env.APP_URL_PUBLICA) return env.APP_URL_PUBLICA.replace(/\/$/, "");
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host;
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** Ejecuta la ruta y traduce los errores: nada interno sale en la respuesta. */
export async function manejar(f: () => Promise<Response>): Promise<Response> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErrorPermiso) return json({ ok: false, error: e.message, codigo: e.permiso === "sesion" ? "sesion" : "permiso" }, e.permiso === "sesion" ? 401 : 403);
    if (e instanceof ErrorSaas) return json({ ok: false, error: e.message, codigo: e.codigo }, e.codigo === "conflicto" ? 409 : e.codigo === "limite" ? 429 : e.codigo === "no-encontrado" ? 404 : 400);
    logError("en una ruta del SaaS", e);
    return json({ ok: false, error: "Algo ha fallado. Vuelve a intentarlo en un momento." }, 500);
  }
}

/**
 * Abre la sesión de una persona ya identificada: si tiene una sola agencia disponible entra en ella; con varias, va al
 * selector; sin ninguna, a la plataforma (si lo es) o a la bienvenida. Devuelve la cookie y adónde ir.
 */
export async function abrirSesion(usuarioId: string, agenciaPreferida?: string): Promise<{ cookie: string; destino: string }> {
  const { firmarSesionSaas, cabeceraSesionSaas } = await import("./sesion-saas");
  const { misAgencias } = await import("./saas");
  const disponibles = (await misAgencias(usuarioId)).filter((a) => a.disponible);
  const elegida = agenciaPreferida ? disponibles.find((a) => a.id === agenciaPreferida) : disponibles.length === 1 ? disponibles[0] : undefined;
  let destino = "/panel";
  if (elegida) destino = "/panel";
  else if (disponibles.length > 1) destino = "/agencias";
  else destino = (await esPlataforma(usuarioId)) ? "/plataforma" : "/bienvenida";
  return { cookie: cabeceraSesionSaas(firmarSesionSaas({ u: usuarioId, a: elegida?.id ?? null })), destino };
}
