import { randomBytes } from "node:crypto";
import type { Conexion } from "./conexion";
import { insertarSemilla } from "./bd";
import { REGLAS_POR_DEFECTO } from "./agenda";
import { CUERPO_GENERAL } from "./configuracion";
import { crearSemilla } from "./semilla";
import { hashClave } from "./sesion";
import { CAMPOS_REFORMAS, VOCABULARIO_REFORMAS } from "./vocabulario";

// Datos de DEMOSTRACIÓN para probar la web sin Supabase. Solo se cargan con SAAS_DEMO=1, con AUTH_PROVEEDOR=local y
// sobre una base local (PGlite): nunca sobre Supabase. Las contraseñas son de prueba y valen solo para esta demo.
// Cada cuenta es UNA agencia. La demo trae «Demo Autos» (la agencia principal, con su equipo), una segunda agencia
// «Sur Automotores (demo)» con su propio equipo, solo para comprobar que una agencia no ve los datos de otra,
// y una administradora de plataforma aparte.

/** Contraseña de las cuentas de demostración: sale de DEMO_CLAVE o se genera al azar en cada arranque (no hay ninguna fija en el repositorio). */
export const CLAVE_DEMO = process.env.DEMO_CLAVE ?? `demo-${randomBytes(10).toString("hex")}`;
export const AGENCIA_DEMO = { slug: "demo-autos", nombre: "Demo Autos" };
export const AGENCIA_DEMO_2 = { slug: "sur-automotores", nombre: "Sur Automotores (demo)" };

export const USUARIOS_DEMO = [
  { email: "plataforma@demo.test", nombre: "Admin Plataforma" },
  { email: "dueno@demo.test", nombre: "Dueño Demo Autos" },
  { email: "admin@demo.test", nombre: "Administrador Demo Autos" },
  { email: "vendedor@demo.test", nombre: "Vendedor Demo Autos" },
  { email: "sur@demo.test", nombre: "Dueño Sur" },
  { email: "vendedor-sur@demo.test", nombre: "Vendedor Sur" },
] as const;

/** Clientes, consultas, visitas y conversaciones de EJEMPLO de una agencia de autos (marcados como ejemplo en la base). */
export async function cargarEjemplosDeAutos(bd: Conexion, agenciaId: string, nombre: string): Promise<number> {
  const semilla = crearSemilla(nombre, new Date(), {
    sector: "personalizado",
    base: "generico",
    plantilla: CUERPO_GENERAL,
    reglas: { ...REGLAS_POR_DEFECTO, zona: "America/Argentina/Buenos_Aires" },
    vocabulario: {
      ...VOCABULARIO_REFORMAS,
      cita: { singular: "visita", plural: "visitas", genero: "f" },
      catalogo: { singular: "auto", plural: "autos", genero: "m" },
    },
    campos: CAMPOS_REFORMAS,
    moneda: "ARS",
  });
  return bd.transaccion(async (c) => {
    await c.ejecutar("UPDATE ajustes SET leads_prueba = true, ejemplos_de = 'personalizado' WHERE agencia_id = $1", [agenciaId]);
    return insertarSemilla(c, agenciaId, semilla);
  });
}

export async function sembrarDemo(bd: Conexion, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (env.SAAS_DEMO !== "1" || env.AUTH_PROVEEDOR !== "local" || env.SUPABASE_DB_URL) return false;
  const [hay] = await bd.filas("SELECT 1 FROM public.usuarios WHERE email = 'plataforma@demo.test'");
  if (hay) return false;
  const hash = await hashClave(CLAVE_DEMO);
  const id = new Map<string, string>();
  const alta = async (email: string, nombre: string, clave: string) => {
    const [f] = await bd.filas<{ id: string }>("INSERT INTO public.usuarios (email, nombre) VALUES ($1, $2) RETURNING id", [email, nombre]);
    id.set(email, f.id);
    await bd.ejecutar("INSERT INTO private.credenciales (usuario_id, hash) VALUES ($1, $2)", [f.id, clave === CLAVE_DEMO ? hash : await hashClave(clave)]);
    return f.id;
  };
  for (const u of USUARIOS_DEMO) await alta(u.email, u.nombre, CLAVE_DEMO);
  await bd.ejecutar("INSERT INTO public.plataforma_admins (usuario_id) VALUES ($1)", [id.get("plataforma@demo.test")]);

  // Cuenta propia opcional (DEMO_ADMIN_EMAIL y DEMO_ADMIN_CLAVE, del entorno local y nunca del repositorio):
  // administradora de la plataforma y propietaria de la agencia.
  const correo = env.DEMO_ADMIN_EMAIL?.trim().toLowerCase();
  const claveAdmin = env.DEMO_ADMIN_CLAVE;
  const propia = correo && claveAdmin && claveAdmin.length >= 10 ? await alta(correo, "Administrador", claveAdmin) : null;
  if (propia) await bd.ejecutar("INSERT INTO public.plataforma_admins (usuario_id) VALUES ($1)", [propia]);

  const [a] = await bd.filas<{ id: string }>("INSERT INTO public.agencias (slug, nombre) VALUES ($1, $2) RETURNING id", [AGENCIA_DEMO.slug, AGENCIA_DEMO.nombre]);
  await bd.ejecutar("INSERT INTO public.ajustes (agencia_id, leads_prueba) VALUES ($1, false)", [a.id]);
  await bd.ejecutar("INSERT INTO public.agencia_conexiones (agencia_id) VALUES ($1)", [a.id]);
  await bd.ejecutar("INSERT INTO public.agencia_limites_ia (agencia_id) VALUES ($1)", [a.id]);
  const dueno = propia ?? id.get("dueno@demo.test");
  await bd.ejecutar("INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'propietario')", [a.id, dueno]);
  await bd.ejecutar("UPDATE public.agencias SET propietario_principal = $2 WHERE id = $1", [a.id, dueno]);
  if (propia) await bd.ejecutar("INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'propietario')", [a.id, id.get("dueno@demo.test")]);
  await bd.ejecutar("INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'administrador'), ($1, $3, 'vendedor')", [a.id, id.get("admin@demo.test"), id.get("vendedor@demo.test")]);
  await cargarEjemplosDeAutos(bd, a.id, AGENCIA_DEMO.nombre);
  // El nombre que se ve en el panel y en la web pública.
  await bd.ejecutar("UPDATE public.ajustes SET configuracion = $1::text::jsonb WHERE agencia_id = $2", [JSON.stringify({ negocio: { nombre: AGENCIA_DEMO.nombre } }), a.id]);

  // Segunda agencia: otro equipo, otros clientes. Ninguna cuenta de Demo Autos pertenece a ella ni al revés.
  const [b] = await bd.filas<{ id: string }>("INSERT INTO public.agencias (slug, nombre) VALUES ($1, $2) RETURNING id", [AGENCIA_DEMO_2.slug, AGENCIA_DEMO_2.nombre]);
  await bd.ejecutar("INSERT INTO public.ajustes (agencia_id, leads_prueba) VALUES ($1, false)", [b.id]);
  await bd.ejecutar("INSERT INTO public.agencia_conexiones (agencia_id) VALUES ($1)", [b.id]);
  await bd.ejecutar("INSERT INTO public.agencia_limites_ia (agencia_id) VALUES ($1)", [b.id]);
  await bd.ejecutar("INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'propietario'), ($1, $3, 'vendedor')", [b.id, id.get("sur@demo.test"), id.get("vendedor-sur@demo.test")]);
  await bd.ejecutar("UPDATE public.agencias SET propietario_principal = $2 WHERE id = $1", [b.id, id.get("sur@demo.test")]);
  await cargarEjemplosDeAutos(bd, b.id, AGENCIA_DEMO_2.nombre);
  await bd.ejecutar("UPDATE public.ajustes SET configuracion = $1::text::jsonb WHERE agencia_id = $2", [JSON.stringify({ negocio: { nombre: AGENCIA_DEMO_2.nombre } }), b.id]);
  return true;
}
