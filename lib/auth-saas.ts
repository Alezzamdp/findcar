import { verificarJwt, type ClavesJwt, type IdentidadJwt } from "./jwt-supabase";
import {
  aplicarReinicioLocal,
  crearUsuarioPorInvitacion,
  entrarLocal,
  ErrorSaas,
  infoInvitacion,
  pedirReinicioLocal,
  registrarLocalPorInvitacion,
  usuarioDeAuth,
  validarClave,
} from "./saas";
import { intentoLogin, olvidarIntentos } from "./sesion";

// El proveedor de identidad del modo SaaS. Dos, y hay que elegir uno a propósito con AUTH_PROVEEDOR:
//
//  · «supabase»: Supabase Auth (GoTrue) por su API REST. La contraseña, la confirmación del correo y la recuperación
//    viven en Supabase; este servidor solo verifica el JWT que devuelve y lo liga a un usuario ya dado de alta.
//    NO SE HA PROBADO CONTRA UN PROYECTO REAL (spike S8): está probado con respuestas simuladas.
//  · «local»: cuentas con contraseña guardada (hash scrypt) en esta misma base. Es un MODO DE PRUEBA para demos y
//    desarrollo sin Supabase; no envía correos ni confirma direcciones.
//
// Sin AUTH_PROVEEDOR no se puede iniciar sesión: no hay una puerta abierta por omisión.

export type NombreProveedor = "local" | "supabase";

export function proveedorConfigurado(env: Record<string, string | undefined> = process.env): NombreProveedor | null {
  if (env.AUTH_PROVEEDOR === "local") return "local";
  if (env.AUTH_PROVEEDOR === "supabase" && env.SUPABASE_URL && env.SUPABASE_ANON_KEY) return "supabase";
  return null;
}

/** Qué falta para que el inicio de sesión funcione, sin enseñar ningún valor. */
export function faltantesDeAuth(env: Record<string, string | undefined> = process.env): string[] {
  const f: string[] = [];
  if (!env.SESION_SECRETO || env.SESION_SECRETO.length < 32) f.push("SESION_SECRETO (mínimo 32 caracteres)");
  if (env.AUTH_PROVEEDOR === "supabase") {
    if (!env.SUPABASE_URL) f.push("SUPABASE_URL");
    if (!env.SUPABASE_ANON_KEY) f.push("SUPABASE_ANON_KEY");
    if (!env.SUPABASE_JWT_SECRET) f.push("SUPABASE_JWT_SECRET (o claves públicas del JWKS)");
  } else if (env.AUTH_PROVEEDOR !== "local") {
    f.push("AUTH_PROVEEDOR (local o supabase)");
  }
  return f;
}

const correo = (e: string) => e.trim().toLowerCase();
const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Los usuarios no reciben detalles de por qué falló un login: siempre el mismo texto. */
export const ERROR_CREDENCIALES = "El correo o la contraseña no son correctos";

// ─── Supabase Auth (REST) ─────────────────────────────────────────────────────────────────────────

const INTERVALO_JWKS_MS = 10 * 60 * 1000;
let jwks: { en: number; claves: ClavesJwt["jwks"] } | undefined;

async function clavesJwt(env: Record<string, string | undefined>): Promise<ClavesJwt> {
  const claves: ClavesJwt = { secretoHs256: env.SUPABASE_JWT_SECRET || undefined };
  const url = env.SUPABASE_JWKS_URL || (env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json` : "");
  if (url && url.startsWith("https://")) {
    if (!jwks || Date.now() - jwks.en > INTERVALO_JWKS_MS) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (r.ok) jwks = { en: Date.now(), claves: ((await r.json()) as { keys?: ClavesJwt["jwks"] }).keys ?? [] };
      } catch {
        // Sin JWKS se sigue con el secreto (si hay); no se rompe el login por una caída del endpoint.
      }
    }
    claves.jwks = jwks?.claves;
  }
  return claves;
}

export function olvidarJwks(): void {
  jwks = undefined;
}

async function gotrue(env: Record<string, string | undefined>, ruta: string, cuerpo: unknown, bearer?: string, metodo: "POST" | "PUT" = "POST"): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const r = await fetch(`${env.SUPABASE_URL!.replace(/\/$/, "")}/auth/v1${ruta}`, {
    method: metodo,
    headers: { "content-type": "application/json", apikey: env.SUPABASE_ANON_KEY!, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(10_000),
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await r.json()) as Record<string, unknown>;
  } catch {
    // Sin cuerpo.
  }
  return { ok: r.ok, status: r.status, json };
}

/** El JWT de acceso → la identidad verificada (firma, audiencia, vencimiento) y, si hace falta, el correo confirmado. */
export async function identidadDeAccessToken(token: string, env: Record<string, string | undefined> = process.env): Promise<IdentidadJwt | null> {
  const id = verificarJwt(token, await clavesJwt(env), { emisor: env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1` : undefined });
  if (!id || !id.emailConfirmado) return null;
  return id;
}

async function entrarSupabase(email: string, clave: string, env: Record<string, string | undefined>): Promise<string | null> {
  const r = await gotrue(env, "/token?grant_type=password", { email, password: clave });
  if (!r.ok || typeof r.json.access_token !== "string") return null;
  const id = await identidadDeAccessToken(r.json.access_token, env);
  return id ? usuarioDeAuth(id.authId, id.email) : null;
}

// ─── Operaciones (las llaman las rutas /api/auth/*) ───────────────────────────────────────────────

/** Entra con correo y contraseña. Limita los intentos por correo+IP. Devuelve el id del usuario o null. */
export async function entrar(email: string, clave: string, ip: string, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const p = proveedorConfigurado(env);
  if (!p) throw new ErrorSaas("El inicio de sesión no está configurado en este servidor");
  const e = correo(email);
  if (!CORREO.test(e) || typeof clave !== "string" || clave.length === 0 || clave.length > 200) return null;
  const llave = `${e}|${ip}`;
  if (!intentoLogin(llave, Date.now()).permitido) throw new ErrorSaas("Demasiados intentos. Espera unos minutos y vuelve a probar.", "limite");
  const id = p === "local" ? await entrarLocal(e, clave) : await entrarSupabase(e, clave, env);
  if (id) olvidarIntentos(llave);
  return id;
}

/** Crea la cuenta de quien llega con una invitación y devuelve su id (con Supabase, mandando el correo de confirmación). */
export async function registrar(token: string, nombre: string, clave: string, env: Record<string, string | undefined> = process.env): Promise<{ usuarioId: string | null; confirmarCorreo: boolean }> {
  const p = proveedorConfigurado(env);
  if (!p) throw new ErrorSaas("El inicio de sesión no está configurado en este servidor");
  if (p === "local") return { usuarioId: await registrarLocalPorInvitacion(token, nombre, clave), confirmarCorreo: false };
  validarClave(clave);
  const info = await infoInvitacion(token);
  if (!info || info.estado !== "pendiente") throw new ErrorSaas("La invitación no es válida o venció");
  const r = await gotrue(env, "/signup", { email: info.email, password: clave, data: { nombre: nombre.trim().slice(0, 120) } });
  if (!r.ok) throw new ErrorSaas("No se pudo crear la cuenta. Si ya tienes una, inicia sesión.", "conflicto");
  await crearUsuarioPorInvitacion(token, nombre);
  // Con confirmación de correo activada en Supabase no hay sesión hasta que la persona confirma.
  return { usuarioId: null, confirmarCorreo: true };
}

/** Pide el correo para restablecer la contraseña. Devuelve el token solo en modo local (el servidor decide si lo muestra). */
export async function recuperar(email: string, redirigirA: string, env: Record<string, string | undefined> = process.env): Promise<{ tokenLocal: string | null }> {
  const p = proveedorConfigurado(env);
  if (!p) throw new ErrorSaas("El inicio de sesión no está configurado en este servidor");
  const e = correo(email);
  if (!CORREO.test(e)) return { tokenLocal: null };
  if (p === "local") return { tokenLocal: await pedirReinicioLocal(e) };
  await gotrue(env, `/recover?redirect_to=${encodeURIComponent(redirigirA)}`, { email: e }).catch(() => undefined);
  return { tokenLocal: null };
}

/** Cambia la contraseña: con el token propio (local) o con el access_token del enlace de recuperación de Supabase. */
export async function restablecer(credencial: string, clave: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  const p = proveedorConfigurado(env);
  if (!p) throw new ErrorSaas("El inicio de sesión no está configurado en este servidor");
  validarClave(clave);
  if (p === "local") return aplicarReinicioLocal(credencial, clave);
  const id = await identidadDeAccessToken(credencial, env);
  if (!id) throw new ErrorSaas("El enlace no es válido o venció");
  const r = await gotrue(env, "/user", { password: clave }, credencial, "PUT");
  if (!r.ok) throw new ErrorSaas("No se pudo cambiar la contraseña");
}
