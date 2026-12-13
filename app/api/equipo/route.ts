import { ErrorPermiso, puede } from "@/lib/agencia-actual";
import { ErrorSaas, cambiarRol, enlaceDeInvitacion, fijarActiva, invitar, listarEquipo, listarInvitaciones, reenviarInvitacion, revocarInvitacion, type RolAgencia } from "@/lib/saas";
import { baseUrl, cuerpo, json, manejar, texto } from "@/lib/ruta-saas";
import { ambitoDeLaPeticion } from "@/lib/sesion-saas";

export async function GET() {
  return manejar(async () => {
    const a = await ambitoDeLaPeticion();
    if (!puede(a, "gestionar_usuarios")) throw new ErrorPermiso("gestionar_usuarios", "No tienes permiso para ver el equipo");
    const [integrantes, invitaciones] = await Promise.all([listarEquipo(), listarInvitaciones()]);
    return json({ ok: true, integrantes, invitaciones, puedeGestionarPropietarios: puede(a, "gestionar_propietarios"), correoConfigurado: false });
  });
}

// Todas las acciones del equipo: la agencia es siempre la de la sesión; el cuerpo solo dice a quién y qué.
export async function POST(req: Request) {
  return manejar(async () => {
    const c = await cuerpo(req);
    const accion = texto(c.accion, 20);
    const base = baseUrl(req);
    switch (accion) {
      case "invitar": {
        const r = await invitar(texto(c.email, 254), texto(c.rol, 20) as RolAgencia);
        return json({ ok: true, id: r.id, enlace: enlaceDeInvitacion(base, r.token) });
      }
      case "reenviar": {
        const r = await reenviarInvitacion(texto(c.id, 64));
        return json({ ok: true, enlace: enlaceDeInvitacion(base, r.token) });
      }
      case "revocar":
        await revocarInvitacion(texto(c.id, 64));
        return json({ ok: true });
      case "rol":
        await cambiarRol(texto(c.usuarioId, 64), texto(c.rol, 20) as RolAgencia);
        return json({ ok: true });
      case "suspender":
      case "reactivar":
        await fijarActiva(texto(c.usuarioId, 64), accion === "reactivar");
        return json({ ok: true });
      default:
        throw new ErrorSaas("Acción desconocida");
    }
  });
}
