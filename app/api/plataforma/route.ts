import { altaAgencia, cambiarEstadoAgencia, editarAgenciaPlataforma, enlaceDeInvitacion, ErrorSaas, fijarLimitesIa, fijarPrecioModeloIa, leerAgenciaPlataforma, listarAgenciasPlataforma, listarPreciosIa } from "@/lib/saas";
import { baseUrl, cuerpo, json, manejar, plataformaDe, texto } from "@/lib/ruta-saas";

const numeroOVacio = (v: unknown): number | null => (v === null || v === "" || v === undefined ? null : Number(v));

export async function GET(req: Request) {
  return manejar(async () => {
    const u = await plataformaDe(req);
    const id = new URL(req.url).searchParams.get("agencia");
    if (id) return json({ ok: true, agencia: await leerAgenciaPlataforma(u, id) });
    return json({ ok: true, agencias: await listarAgenciasPlataforma(u), precios: await listarPreciosIa(u) });
  });
}

export async function POST(req: Request) {
  return manejar(async () => {
    const u = await plataformaDe(req);
    const c = await cuerpo(req);
    const accion = texto(c.accion, 20);
    const id = texto(c.agenciaId, 64);
    const datos = {
      nombre: texto(c.nombre, 120), nombreLegal: texto(c.nombreLegal, 200), cuit: texto(c.cuit, 20), direccion: texto(c.direccion, 200),
      telefono: texto(c.telefono, 40), emailContacto: texto(c.emailContacto, 254),
    };
    switch (accion) {
      case "alta": {
        const r = await altaAgencia(u, { ...datos, slug: texto(c.slug, 41), propietarioEmail: texto(c.propietarioEmail, 254), plan: texto(c.plan, 40) || undefined });
        return json({ ok: true, agenciaId: r.agenciaId, enlaceActivacion: enlaceDeInvitacion(baseUrl(req), r.tokenActivacion) });
      }
      case "editar":
        await editarAgenciaPlataforma(u, id, { ...datos, plan: texto(c.plan, 40) || undefined });
        return json({ ok: true });
      case "suspender":
      case "reactivar":
        await cambiarEstadoAgencia(u, id, accion === "suspender" ? "suspendida" : "activa");
        return json({ ok: true });
      case "limites":
        await fijarLimitesIa(u, id, { diarioUsd: numeroOVacio(c.diarioUsd), mensualUsd: numeroOVacio(c.mensualUsd), bloquear: c.bloquear !== false, alertaPct: Number(c.alertaPct ?? 80) });
        return json({ ok: true });
      case "precio":
        await fijarPrecioModeloIa(u, texto(c.modelo, 120), Number(c.entrada), Number(c.salida));
        return json({ ok: true });
      default:
        throw new ErrorSaas("Acción desconocida");
    }
  });
}
