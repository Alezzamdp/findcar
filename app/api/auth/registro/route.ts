import { registrar } from "@/lib/auth-saas";
import { aceptarInvitacion } from "@/lib/saas";
import { abrirSesion, cuerpo, json, manejar, texto } from "@/lib/ruta-saas";

// Crear la cuenta con un enlace de invitación (no hay registro abierto: sin invitación no se crea nada).
export async function POST(req: Request) {
  return manejar(async () => {
    const c = await cuerpo(req);
    const token = texto(c.token, 200);
    const r = await registrar(token, texto(c.nombre, 120), texto(c.clave, 300));
    if (!r.usuarioId) return json({ ok: true, confirmarCorreo: r.confirmarCorreo, destino: "/entrar" });
    const agenciaId = await aceptarInvitacion(r.usuarioId, token);
    const { cookie, destino } = await abrirSesion(r.usuarioId, agenciaId);
    return json({ ok: true, destino }, 200, { "Set-Cookie": cookie });
  });
}
