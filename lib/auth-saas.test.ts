import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { decidirAcceso, type PeticionAcceso } from "./acceso";
import { entrar, faltantesDeAuth, identidadDeAccessToken, olvidarJwks, proveedorConfigurado, recuperar, registrar, restablecer } from "./auth-saas";
import { conexionBd } from "./bd";
import { verificarJwt } from "./jwt-supabase";
import { altaAgencia, ErrorSaas } from "./saas";
import { cabeceraSesionSaas, cookieSaasFirmada, DURACION_SESION_MS, firmarSesionSaas, leerSesionSaas } from "./sesion-saas";

// Autenticación del modo SaaS: JWT de Supabase (firmados aquí en la prueba, NO por un Supabase real), sesión por
// cookie firmada, filtro de acceso (CSRF, rutas públicas, sesión vencida) y el adaptador de Supabase Auth con
// respuestas SIMULADAS. Que Supabase real responda igual está pendiente (spike S8).

const SECRETO_JWT = "secreto-jwt-del-proyecto-de-prueba-0123456789";
const SESION = "x".repeat(40);
const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const b64 = (o: unknown) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

function jwtHs(payload: Record<string, unknown>, secreto = SECRETO_JWT, cabecera: Record<string, unknown> = { alg: "HS256", typ: "JWT" }) {
  const cuerpo = `${b64(cabecera)}.${b64(payload)}`;
  return `${cuerpo}.${createHmac("sha256", secreto).update(cuerpo).digest("base64url")}`;
}
const ahoraS = () => Math.floor(Date.now() / 1000);
const claims = (extra: Record<string, unknown> = {}) => ({
  sub: UUID_A, email: "Persona@Ejemplo.test", aud: "authenticated", exp: ahoraS() + 3600, iss: "https://proyecto.supabase.co/auth/v1",
  user_metadata: { email_verified: true }, ...extra,
});

describe("JWT de Supabase", () => {
  const claves = { secretoHs256: SECRETO_JWT };
  it("acepta uno válido y normaliza el correo", () => {
    expect(verificarJwt(jwtHs(claims()), claves)).toMatchObject({ authId: UUID_A, email: "persona@ejemplo.test", emailConfirmado: true });
  });
  it("rechaza vencido, firma ajena, audiencia equivocada, emisor equivocado y datos que faltan", () => {
    expect(verificarJwt(jwtHs(claims({ exp: ahoraS() - 10 })), claves)).toBeNull();
    expect(verificarJwt(jwtHs(claims(), "otro-secreto-que-no-es-el-del-proyecto"), claves)).toBeNull();
    expect(verificarJwt(jwtHs(claims({ aud: "anon" })), claves)).toBeNull();
    expect(verificarJwt(jwtHs(claims()), claves, { emisor: "https://otro.supabase.co/auth/v1" })).toBeNull();
    expect(verificarJwt(jwtHs(claims({ sub: "no-es-uuid" })), claves)).toBeNull();
    expect(verificarJwt(jwtHs(claims({ email: undefined })), claves)).toBeNull();
    expect(verificarJwt(jwtHs(claims({ nbf: ahoraS() + 3600 })), claves)).toBeNull();
    expect(verificarJwt("a.b", claves)).toBeNull();
    expect(verificarJwt("", claves)).toBeNull();
  });
  it("«alg: none» y el cambio de algoritmo no sirven", () => {
    const sinFirma = `${b64({ alg: "none", typ: "JWT" })}.${b64(claims())}.`;
    expect(verificarJwt(sinFirma, claves)).toBeNull();
    const none2 = `${b64({ alg: "none" })}.${b64(claims())}.${Buffer.from("x").toString("base64url")}`;
    expect(verificarJwt(none2, claves)).toBeNull();
    // Sin secreto HS256 configurado, un HS256 válido para otro secreto no pasa.
    expect(verificarJwt(jwtHs(claims()), {})).toBeNull();
  });
  it("ES256 con el JWKS: acepta la firma buena y rechaza la mala y la confusión HS256 con la clave pública", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256" };
    const cab = { alg: "ES256", typ: "JWT", kid: "k1" };
    const cuerpo = `${b64(cab)}.${b64(claims())}`;
    const firma = sign("SHA256", Buffer.from(cuerpo), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
    expect(verificarJwt(`${cuerpo}.${firma}`, { jwks: [jwk] })).toMatchObject({ authId: UUID_A });
    expect(verificarJwt(`${cuerpo}.${firma.slice(0, -4)}AAAA`, { jwks: [jwk] })).toBeNull();
    expect(verificarJwt(`${cuerpo}.${firma}`, { jwks: [{ ...jwk, kid: "otra" }] })).toBeNull();
    // Ataque clásico: HS256 usando como secreto la clave pública publicada.
    const ataque = jwtHs(claims(), JSON.stringify(jwk), { alg: "HS256", typ: "JWT" });
    expect(verificarJwt(ataque, { jwks: [jwk] })).toBeNull();
  });
});

describe("sesión por cookie firmada", () => {
  const env = { SESION_SECRETO: SESION };
  it("firma y lee; vence; no se puede alterar ni firmar con otro secreto", () => {
    const v = firmarSesionSaas({ u: UUID_A, a: UUID_B }, 1_000, env);
    expect(leerSesionSaas(v, 2_000, env)).toMatchObject({ u: UUID_A, a: UUID_B });
    expect(leerSesionSaas(v, 1_000 + DURACION_SESION_MS + 1, env)).toBeNull();
    const [p, f] = v.split(".");
    const otra = Buffer.from(JSON.stringify({ u: UUID_A, a: UUID_A, exp: 9e15 })).toString("base64url");
    expect(leerSesionSaas(`${otra}.${f}`, 2_000, env)).toBeNull();
    expect(leerSesionSaas(`${p}.${f.slice(0, -2)}AA`, 2_000, env)).toBeNull();
    expect(leerSesionSaas(v, 2_000, { SESION_SECRETO: "y".repeat(40) })).toBeNull();
    expect(leerSesionSaas(null, 2_000, env)).toBeNull();
    expect(leerSesionSaas("basura", 2_000, env)).toBeNull();
  });
  it("no firma con identificadores que no son UUID ni sin secreto", () => {
    expect(() => firmarSesionSaas({ u: "1 OR 1=1", a: null }, 1, env)).toThrow();
    expect(() => firmarSesionSaas({ u: UUID_A, a: "x" }, 1, env)).toThrow();
    expect(() => firmarSesionSaas({ u: UUID_A, a: null }, 1, {})).toThrow(/SESION_SECRETO/);
  });
  it("la cookie es HttpOnly, SameSite=Lax y Secure salvo en pruebas locales", () => {
    expect(cabeceraSesionSaas("v", {})).toMatch(/HttpOnly; Secure; SameSite=Lax; Path=\//);
    expect(cabeceraSesionSaas("v", { AUTH_COOKIE_INSEGURA: "1" })).not.toMatch(/Secure/);
  });
  it("el filtro solo cree en cookies firmadas y vigentes", () => {
    process.env.SESION_SECRETO = SESION;
    expect(cookieSaasFirmada(firmarSesionSaas({ u: UUID_A, a: null }))).toBe(true);
    expect(cookieSaasFirmada("x.y")).toBe(false);
    expect(cookieSaasFirmada(null)).toBe(false);
  });
});

describe("filtro de acceso del modo SaaS", () => {
  const base: PeticionAcceso = { ruta: "/cuenta", consulta: "", metodo: "GET", host: "app.test", reenviado: null, sitio: "same-origin", origen: null, tipo: null, cookie: null };
  const con = (p: Partial<PeticionAcceso>, valida = false) => decidirAcceso({ ...base, ...p }, { saas: true, sesionValida: () => valida });
  it("lo público pasa sin sesión; lo demás redirige o da 401", () => {
    expect(con({ ruta: "/entrar" }).tipo).toBe("pasa");
    expect(con({ ruta: "/" }).tipo).toBe("pasa");
    expect(con({ ruta: "/invitacion", consulta: "?token=abc" }).tipo).toBe("pasa");
    expect(con({ ruta: "/cuenta" })).toMatchObject({ tipo: "redirige" });
    expect(con({ ruta: "/panel" })).toMatchObject({ tipo: "redirige" });
    expect(con({ ruta: "/api/leads" })).toMatchObject({ tipo: "respuesta", status: 401 });
    expect(con({ ruta: "/api/plataforma" })).toMatchObject({ tipo: "respuesta", status: 401 });
    expect(con({ ruta: "/api/equipo" })).toMatchObject({ tipo: "respuesta", status: 401 });
  });
  it("con sesión firmada pasa; el webhook siempre pasa", () => {
    expect(con({ ruta: "/cuenta" }, true).tipo).toBe("pasa");
    expect(con({ ruta: "/api/leads" }, true).tipo).toBe("pasa");
    expect(con({ ruta: "/webhook", metodo: "POST", origen: null, tipo: "application/json" }).tipo).toBe("pasa");
  });
  it("CSRF: una escritura solo vale desde el propio sitio y en JSON", () => {
    const post = { metodo: "POST", ruta: "/api/auth/entrar", tipo: "application/json" };
    expect(con({ ...post, origen: "https://app.test" }, true).tipo).toBe("pasa");
    expect(con({ ...post, origen: "https://malo.test" }, true)).toMatchObject({ status: 403 });
    expect(con({ ...post, origen: null }, true)).toMatchObject({ status: 403 });
    expect(con({ ...post, origen: "https://app.test", sitio: "cross-site" }, true)).toMatchObject({ status: 403 });
    expect(con({ ...post, origen: "https://app.test", tipo: "application/x-www-form-urlencoded" }, true)).toMatchObject({ status: 415 });
    expect(con({ ...post, ruta: "/api/equipo", origen: "https://malo.test" }, true)).toMatchObject({ status: 403 });
  });
  it("una escritura sin sesión a una ruta privada da 401 (no la redirige)", () => {
    expect(con({ metodo: "POST", ruta: "/api/equipo", origen: "https://app.test", tipo: "application/json" })).toMatchObject({ status: 401 });
    expect(con({ metodo: "POST", ruta: "/api/plataforma", origen: "https://app.test", tipo: "application/json" })).toMatchObject({ status: 401 });
  });
  it("sin AUTH_MODO=saas todo sigue funcionando como antes (modo local)", () => {
    expect(decidirAcceso({ ...base, host: "localhost:3000", ruta: "/panel" }, {}).tipo).toBe("pasa");
  });
});

describe("configuración del proveedor", () => {
  it("sin AUTH_PROVEEDOR no hay inicio de sesión y se dice qué falta (sin valores)", () => {
    expect(proveedorConfigurado({})).toBeNull();
    expect(faltantesDeAuth({})).toEqual(expect.arrayContaining(["AUTH_PROVEEDOR (local o supabase)", "SESION_SECRETO (mínimo 32 caracteres)"]));
    expect(proveedorConfigurado({ AUTH_PROVEEDOR: "local" })).toBe("local");
    expect(proveedorConfigurado({ AUTH_PROVEEDOR: "supabase" })).toBeNull();
    expect(faltantesDeAuth({ AUTH_PROVEEDOR: "supabase", SESION_SECRETO: SESION })).toEqual(["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_JWT_SECRET (o claves públicas del JWKS)"]);
    expect(proveedorConfigurado({ AUTH_PROVEEDOR: "supabase", SUPABASE_URL: "https://p.supabase.co", SUPABASE_ANON_KEY: "k" })).toBe("supabase");
  });
  it("sin proveedor, entrar falla con un mensaje claro", async () => {
    await expect(entrar("a@a.test", "clave-larga-1234", "1.1.1.1", {})).rejects.toBeInstanceOf(ErrorSaas);
  });
});

describe("Supabase Auth con respuestas simuladas", () => {
  const env = { AUTH_PROVEEDOR: "supabase", SUPABASE_URL: "https://proyecto.supabase.co", SUPABASE_ANON_KEY: "anon-de-prueba", SUPABASE_JWT_SECRET: SECRETO_JWT };
  let plat: string;
  let dueno: string;
  let tokenActivacion: string;
  const respuestas: { url: string; init?: RequestInit }[] = [];
  const responder = (f: (url: string, init?: RequestInit) => { status: number; cuerpo: unknown }) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      respuestas.push({ url, init });
      const r = f(url, init);
      return new Response(JSON.stringify(r.cuerpo), { status: r.status });
    }));

  beforeAll(async () => {
    const bd = await conexionBd();
    const [p] = await bd.filas<{ id: string }>("INSERT INTO usuarios (email) VALUES ('plat@auth.test') RETURNING id");
    plat = p.id;
    await bd.ejecutar("INSERT INTO plataforma_admins (usuario_id) VALUES ($1)", [plat]);
    const a = await altaAgencia(plat, { slug: "auth-a", nombre: "Auth A", propietarioEmail: "persona@ejemplo.test" });
    tokenActivacion = a.tokenActivacion;
    const [u] = await bd.filas<{ id: string }>("SELECT id FROM usuarios WHERE email = 'persona@ejemplo.test'");
    dueno = u.id;
  }, 60_000);
  afterEach(() => {
    vi.unstubAllGlobals();
    respuestas.length = 0;
    olvidarJwks();
  });

  it("login válido: verifica el JWT y liga el sub a la fila del usuario dado de alta", async () => {
    responder(() => ({ status: 200, cuerpo: { access_token: jwtHs(claims({ sub: UUID_B })) } }));
    expect(await entrar("persona@ejemplo.test", "clave-larga-1234", "9.9.9.1", env)).toBe(dueno);
    expect(respuestas[0].url).toBe("https://proyecto.supabase.co/auth/v1/token?grant_type=password");
    expect((respuestas[0].init?.headers as Record<string, string>).apikey).toBe("anon-de-prueba");
    const [u] = await (await conexionBd()).filas<{ auth_id: string }>("SELECT auth_id FROM usuarios WHERE id = $1", [dueno]);
    expect(u.auth_id).toBe(UUID_B);
    // Una segunda vez entra por el sub ya ligado.
    expect(await entrar("persona@ejemplo.test", "clave-larga-1234", "9.9.9.1", env)).toBe(dueno);
  });

  it("credenciales rechazadas por Supabase, token de otro proyecto, correo sin confirmar o persona no dada de alta: no entra", async () => {
    responder(() => ({ status: 400, cuerpo: { error: "invalid_grant" } }));
    expect(await entrar("persona@ejemplo.test", "mala-clave-1234", "9.9.9.2", env)).toBeNull();
    responder(() => ({ status: 200, cuerpo: { access_token: jwtHs(claims(), "secreto-de-otro-proyecto-distinto-123") } }));
    expect(await entrar("persona@ejemplo.test", "clave-larga-1234", "9.9.9.2", env)).toBeNull();
    responder(() => ({ status: 200, cuerpo: { access_token: jwtHs(claims({ user_metadata: { email_verified: false } })) } }));
    expect(await entrar("persona@ejemplo.test", "clave-larga-1234", "9.9.9.2", env)).toBeNull();
    responder(() => ({ status: 200, cuerpo: { access_token: jwtHs(claims({ sub: "33333333-3333-4333-8333-333333333333", email: "intruso@x.test" })) } }));
    expect(await entrar("intruso@x.test", "clave-larga-1234", "9.9.9.2", env)).toBeNull();
    // Y nunca se crea un usuario por haber pasado el login de Supabase.
    expect((await (await conexionBd()).filas("SELECT 1 FROM usuarios WHERE email = 'intruso@x.test'")).length).toBe(0);
  });

  it("un usuario ya ligado a otra identidad de Supabase no puede ser tomado por otra cuenta con el mismo correo", async () => {
    responder(() => ({ status: 200, cuerpo: { access_token: jwtHs(claims({ sub: "44444444-4444-4444-8444-444444444444" })) } }));
    expect(await entrar("persona@ejemplo.test", "clave-larga-1234", "9.9.9.3", env)).toBeNull();
  });

  it("limita los intentos por correo e IP", async () => {
    responder(() => ({ status: 400, cuerpo: {} }));
    for (let i = 0; i < 5; i++) await entrar("fuerza@bruta.test", "mala-clave-1234", "7.7.7.7", env);
    await expect(entrar("fuerza@bruta.test", "mala-clave-1234", "7.7.7.7", env)).rejects.toMatchObject({ codigo: "limite" });
  });

  it("recuperar contraseña: llama a /recover y no revela si el correo existe", async () => {
    responder(() => ({ status: 200, cuerpo: {} }));
    expect(await recuperar("persona@ejemplo.test", "https://app.test/restablecer", env)).toEqual({ tokenLocal: null });
    expect(respuestas[0].url).toContain("/auth/v1/recover?redirect_to=https%3A%2F%2Fapp.test%2Frestablecer");
    expect(await recuperar("no-es-correo", "https://app.test/restablecer", env)).toEqual({ tokenLocal: null });
  });

  it("restablecer: exige un access_token válido del enlace y una contraseña de 10+ caracteres", async () => {
    responder(() => ({ status: 200, cuerpo: {} }));
    await expect(restablecer("token-falso", "nueva-clave-larga-1", env)).rejects.toBeInstanceOf(ErrorSaas);
    await expect(restablecer(jwtHs(claims()), "corta", env)).rejects.toBeInstanceOf(ErrorSaas);
    await restablecer(jwtHs(claims()), "nueva-clave-larga-1", env);
    const llamada = respuestas.at(-1)!;
    expect(llamada.url).toBe("https://proyecto.supabase.co/auth/v1/user");
    expect(llamada.init?.method).toBe("PUT");
  });

  it("registrarse exige una invitación válida; sin ella no se llama a Supabase", async () => {
    responder(() => ({ status: 200, cuerpo: {} }));
    await expect(registrar("token-inventado", "Nombre", "clave-larga-1234", env)).rejects.toBeInstanceOf(ErrorSaas);
    expect(respuestas).toHaveLength(0);
    const r = await registrar(tokenActivacion, "Dueña", "clave-larga-1234", env);
    expect(r).toEqual({ usuarioId: null, confirmarCorreo: true });
    expect(JSON.parse(String(respuestas[0].init?.body))).toMatchObject({ email: "persona@ejemplo.test" });
  });

  it("identidadDeAccessToken usa el JWKS solo por https", async () => {
    expect(await identidadDeAccessToken(jwtHs(claims()), env)).toMatchObject({ authId: UUID_A });
    expect(await identidadDeAccessToken(jwtHs(claims()), { ...env, SUPABASE_JWT_SECRET: "" })).toBeNull();
  });
});
