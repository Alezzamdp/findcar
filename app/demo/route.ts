import { conexionBd } from "@/lib/bd";
import { abrirSesion } from "@/lib/ruta-saas";

// Entrada directa a la DEMO, sin contraseña: abre la sesión del propietario de la agencia ficticia y manda al panel.
// Solo existe si se arrancó con DEMO_ABIERTA=1 sobre la demo local (SAAS_DEMO=1, proveedor local, base en memoria).
// En cualquier otro caso responde 404, así que no hay forma de activarlo en una instalación real por accidente.

export async function GET() {
  const abierta = process.env.DEMO_ABIERTA === "1" && process.env.SAAS_DEMO === "1" && process.env.AUTH_PROVEEDOR === "local" && !process.env.SUPABASE_DB_URL;
  if (!abierta) return new Response("No encontrado", { status: 404 });
  const [u] = await (await conexionBd()).filas<{ id: string }>("SELECT id FROM usuarios WHERE email = 'dueno@demo.test' AND activo");
  if (!u) return new Response("La demo todavía se está preparando: probá de nuevo en unos segundos.", { status: 503, headers: { "Retry-After": "5" } });
  const { cookie } = await abrirSesion(u.id);
  return new Response(null, { status: 307, headers: { Location: "/panel", "Set-Cookie": cookie, "Cache-Control": "no-store" } });
}
