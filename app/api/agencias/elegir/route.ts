import { misAgencias } from "@/lib/saas";
import { cuerpo, json, manejar, sesionDe, texto } from "@/lib/ruta-saas";
import { cabeceraSesionSaas, firmarSesionSaas } from "@/lib/sesion-saas";
import { ErrorPermiso } from "@/lib/agencia-actual";

// Cambiar de agencia: la elegida tiene que estar entre las de ESTA persona, comprobado en la base de datos.
export async function POST(req: Request) {
  return manejar(async () => {
    const s = await sesionDe(req);
    const c = await cuerpo(req);
    const id = texto(c.agenciaId, 64);
    const a = (await misAgencias(s.u)).find((x) => x.id === id && x.disponible);
    if (!a) throw new ErrorPermiso("agencia", "No tienes acceso a esa agencia");
    return json({ ok: true, destino: "/panel" }, 200, { "Set-Cookie": cabeceraSesionSaas(firmarSesionSaas({ u: s.u, a: a.id })) });
  });
}
