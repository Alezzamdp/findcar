import { ambitoDeLaPeticion } from "@/lib/sesion-saas";
import { ErrorPermiso } from "@/lib/agencia-actual";
import { misAgencias, perfilDe } from "@/lib/saas";
import { json, manejar, sesionDe } from "@/lib/ruta-saas";

// Quién soy, mis agencias y, si hay una elegida, mi rol y mis permisos en ella (comprobados ahora en la base).
export async function GET(req: Request) {
  return manejar(async () => {
    const s = await sesionDe(req);
    const perfil = await perfilDe(s.u);
    if (!perfil) throw new ErrorPermiso("sesion", "Tienes que iniciar sesión");
    const agencias = await misAgencias(s.u);
    let activa: { id: string; nombre: string; rol: string; permisos: string[] } | null = null;
    if (s.a) {
      try {
        const a = await ambitoDeLaPeticion();
        activa = { id: a.agenciaId, nombre: agencias.find((x) => x.id === a.agenciaId)?.nombre ?? "", rol: a.rol, permisos: [...a.permisos].sort() };
      } catch (e) {
        if (!(e instanceof ErrorPermiso)) throw e; // membresía revocada o agencia suspendida: sin agencia activa
      }
    }
    return json({ ok: true, perfil, agencias, activa });
  });
}
