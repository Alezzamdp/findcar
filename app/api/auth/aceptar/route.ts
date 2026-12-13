import { aceptarInvitacion } from "@/lib/saas";
import { abrirSesion, cuerpo, json, manejar, sesionDe, texto } from "@/lib/ruta-saas";

// Aceptar una invitación estando ya identificado: el correo de la cuenta tiene que ser el invitado.
export async function POST(req: Request) {
  return manejar(async () => {
    const s = await sesionDe(req);
    const c = await cuerpo(req);
    const agenciaId = await aceptarInvitacion(s.u, texto(c.token, 200));
    const { cookie, destino } = await abrirSesion(s.u, agenciaId);
    return json({ ok: true, destino }, 200, { "Set-Cookie": cookie });
  });
}
