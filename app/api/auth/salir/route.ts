import { json, manejar } from "@/lib/ruta-saas";
import { COOKIE_SESION, cookieSesionCaducada, leerSesionSaas, revocarSesiones } from "@/lib/sesion-saas";

// Cerrar sesión: además de borrar la cookie del navegador, invalida en el servidor las sesiones de esta persona
// emitidas hasta ahora (migración 0012), para que una cookie copiada deje de servir.
export async function POST(req: Request) {
  return manejar(async () => {
    const crudo = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE_SESION}=`))?.slice(COOKIE_SESION.length + 1);
    const s = leerSesionSaas(crudo);
    if (s) {
      const { conexionBd } = await import("@/lib/bd");
      await revocarSesiones(await conexionBd(), s.u);
    }
    return json({ ok: true, destino: "/entrar" }, 200, { "Set-Cookie": cookieSesionCaducada() });
  });
}
