import { editarMiAgencia, leerMiAgencia, type CambiosAgencia } from "@/lib/saas";
import { cuerpo, json, manejar, texto } from "@/lib/ruta-saas";

export async function GET() {
  return manejar(async () => json({ ok: true, agencia: await leerMiAgencia() }));
}

export async function PATCH(req: Request) {
  return manejar(async () => {
    const c = await cuerpo(req);
    const cambios: CambiosAgencia = {};
    for (const k of ["nombre", "nombreLegal", "cuit", "direccion", "telefono", "emailContacto", "pais", "idioma", "zonaHoraria"] as const) {
      if (k in c) cambios[k] = texto(c[k], 200);
    }
    await editarMiAgencia(cambios);
    return json({ ok: true, agencia: await leerMiAgencia() });
  });
}
